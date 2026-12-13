// End-to-end checks of the extension's backend against a running panel that has it installed
// and enabled. They call the panel over HTTP the way the browser and Wings do.
//
//   PANEL_URL        the panel, e.g. http://127.0.0.1:8765
//   FIXTURES         path of the JSON that fixtures.php printed
//   PANEL_CONTAINER  docker container running the panel, for helper.php and artisan
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import test from 'node:test';

const PANEL = process.env.PANEL_URL ?? 'http://127.0.0.1:8765';
const CONTAINER = process.env.PANEL_CONTAINER ?? 'ptero-envs-e2e-panel';
const fixtures = JSON.parse(fs.readFileSync(process.env.FIXTURES ?? new URL('./fixtures.json', import.meta.url), 'utf8'));

const base = (server = fixtures.server) => `/api/client/servers/${server}/extensions/ptero-envs/variables`;

async function call(token, method, path, body) {
    const response = await fetch(PANEL + path, {
        method,
        headers: {
            Accept: 'application/json',
            Authorization: `Bearer ${token}`,
            ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await response.text();

    return { status: response.status, body: text ? JSON.parse(text) : null };
}

const php = (...args) => JSON.parse(execFileSync('docker', ['exec', CONTAINER, 'php', '/e2e/helper.php', ...args], { encoding: 'utf8' }));
const artisan = (...args) => execFileSync('docker', ['exec', CONTAINER, 'php', 'artisan', ...args], { encoding: 'utf8' });

/** The environment the panel sends Wings for the server. */
async function wingsEnvironment(server = fixtures.server) {
    const response = await call(fixtures.node_token, 'GET', `/api/remote/servers/${server}`);
    assert.equal(response.status, 200);

    return response.body.settings.environment;
}

const errorOf = (response, field = 'key') => {
    assert.equal(response.status, 422, JSON.stringify(response.body));
    const error = response.body.errors.find((item) => item.meta?.source_field === field);
    assert.ok(error, `no error for "${field}" in ${JSON.stringify(response.body.errors)}`);

    return error.detail;
};

const { owner, admin, reader, editor, no_startup: noStartup, stranger } = fixtures;
let token; // id of API_TOKEN

test('a server starts with no custom variables and the default limit', async () => {
    const response = await call(owner, 'GET', base());

    assert.equal(response.status, 200);
    assert.deepEqual(response.body, { data: [], meta: { limit: 50 } });
});

test('requests without access to the server are refused', async () => {
    assert.equal((await call('not-a-token', 'GET', base())).status, 401);
    assert.equal((await call(stranger, 'GET', base())).status, 404);
    assert.equal((await call(stranger, 'POST', base(), { key: 'SNEAKY', value: '1' })).status, 404);
});

test('a subuser without the startup permissions is refused', async () => {
    assert.equal((await call(noStartup, 'GET', base())).status, 403);
    assert.equal((await call(noStartup, 'POST', base(), { key: 'SNEAKY', value: '1' })).status, 403);
});

test('the extension adds no permissions of its own', async () => {
    const response = await call(owner, 'GET', '/api/client/permissions');

    assert.equal(response.status, 200);
    const groups = Object.keys(response.body.attributes.permissions);
    assert.ok(groups.includes('startup'));
    assert.deepEqual(groups.filter((group) => group.startsWith('ext.')), []);
});

test('the owner adds a variable', async () => {
    const response = await call(owner, 'POST', base(), { key: 'API_TOKEN', value: 'abc 123=xyz' });

    assert.equal(response.status, 201, JSON.stringify(response.body));
    assert.equal(response.body.data.key, 'API_TOKEN');
    assert.equal(response.body.data.value, 'abc 123=xyz');
    assert.equal(response.body.data.conflict, null);
    token = response.body.data.id;
});

test('a subuser with startup.read sees variables but cannot change them', async () => {
    const list = await call(reader, 'GET', base());
    assert.equal(list.status, 200);
    assert.deepEqual(list.body.data.map((item) => [item.key, item.value]), [['API_TOKEN', 'abc 123=xyz']]);

    assert.equal((await call(reader, 'POST', base(), { key: 'OTHER', value: '1' })).status, 403);
    assert.equal((await call(reader, 'PATCH', `${base()}/${token}`, { value: 'changed' })).status, 403);
    assert.equal((await call(reader, 'DELETE', `${base()}/${token}`)).status, 403);
    assert.equal((await call(owner, 'GET', base())).body.data[0].value, 'abc 123=xyz');
});

test('a subuser with startup.update, and an administrator, can change variables', async () => {
    const created = await call(editor, 'POST', base(), { key: 'REGION', value: 'eu' });
    assert.equal(created.status, 201, JSON.stringify(created.body));

    const updated = await call(admin, 'PATCH', `${base()}/${created.body.data.id}`, { value: 'us' });
    assert.equal(updated.status, 200, JSON.stringify(updated.body));
    assert.equal(updated.body.data.value, 'us');
});

test('an empty value is allowed', async () => {
    const created = await call(owner, 'POST', base(), { key: 'EMPTY_ONE', value: '' });
    assert.equal(created.status, 201, JSON.stringify(created.body));
    assert.equal(created.body.data.value, '');

    const cleared = await call(owner, 'PATCH', `${base()}/${created.body.data.id}`, { value: null });
    assert.equal(cleared.status, 200);
    assert.equal(cleared.body.data.value, '');
});

test('names that are not valid environment variable names are refused', async () => {
    for (const key of ['lowercase', '1ST', 'WITH-DASH', 'WITH SPACE', 'WITH.DOT', 'A=B', 'A'.repeat(129)]) {
        errorOf(await call(owner, 'POST', base(), { key, value: 'x' }));
    }
    errorOf(await call(owner, 'POST', base(), { value: 'x' }));
    assert.equal((await call(owner, 'POST', base(), { key: 'A'.repeat(128), value: 'x' })).status, 201);
});

test('names the Panel and Wings set themselves are refused', async () => {
    for (const key of ['STARTUP', 'SERVER_MEMORY', 'SERVER_IP', 'SERVER_PORT', 'TZ', 'P_SERVER_UUID', 'P_ANYTHING']) {
        assert.match(errorOf(await call(owner, 'POST', base(), { key, value: 'x' })), /The Panel sets/);
    }
});

test('a custom variable cannot take the name of one of the egg', async () => {
    for (const key of fixtures.egg_variables) {
        assert.match(errorOf(await call(owner, 'POST', base(), { key, value: 'x' })), /already has a variable named/);
    }
});

test('a name is used once per server', async () => {
    assert.match(errorOf(await call(owner, 'POST', base(), { key: 'API_TOKEN', value: 'again' })), /already has a custom variable named API_TOKEN/);
});

test('values with line breaks, and overlong values, are refused', async () => {
    errorOf(await call(owner, 'POST', base(), { key: 'MULTILINE', value: 'a\nb' }), 'value');
    errorOf(await call(owner, 'POST', base(), { key: 'TOO_LONG', value: 'x'.repeat(4097) }), 'value');
    errorOf(await call(owner, 'PATCH', `${base()}/${token}`, { value: 'a\rb' }), 'value');
    errorOf(await call(owner, 'PATCH', `${base()}/${token}`, {}), 'value');
});

test('a variable of another server cannot be reached through this one', async () => {
    const foreign = await call(admin, 'POST', base(fixtures.other_server), { key: 'ELSEWHERE', value: '1' });
    assert.equal(foreign.status, 201, JSON.stringify(foreign.body));

    assert.equal((await call(owner, 'PATCH', `${base()}/${foreign.body.data.id}`, { value: '2' })).status, 404);
    assert.equal((await call(owner, 'DELETE', `${base()}/${foreign.body.data.id}`)).status, 404);
    assert.equal((await call(owner, 'PATCH', `${base()}/99999999`, { value: '2' })).status, 404);
    assert.equal((await call(admin, 'GET', base(fixtures.other_server))).body.data[0].value, '1');
});

test('Wings receives the custom variables next to the unchanged ones of the egg', async () => {
    const before = php('environment', String(fixtures.server_id));
    const environment = await wingsEnvironment();

    assert.equal(environment.API_TOKEN, 'abc 123=xyz');
    assert.equal(environment.REGION, 'us');
    assert.equal(environment.EMPTY_ONE, '');
    // The egg's variables and the Panel's own are exactly what they were.
    assert.equal(environment.SERVER_JARFILE, 'server.jar');
    assert.equal(environment.MINECRAFT_VERSION, 'latest');
    assert.equal(environment.BUILD_NUMBER, 'latest');
    assert.match(environment.STARTUP, /^java /);
    assert.equal(environment.P_SERVER_UUID, fixtures.server);
    assert.deepEqual(before, environment);

    // The structure egg configuration placeholders resolve against carries them too.
    assert.equal(php('legacy-environment', String(fixtures.server_id)).API_TOKEN, 'abc 123=xyz');
});

test('one server never gets the variables of another', async () => {
    const environment = await wingsEnvironment(fixtures.other_server);

    assert.equal(environment.ELSEWHERE, '1');
    assert.equal('API_TOKEN' in environment, false);
    assert.equal('ELSEWHERE' in (await wingsEnvironment()), false);
});

test('a variable the egg defines later wins, and the custom one says so', async () => {
    php('egg-var-add', String(fixtures.server_id), 'API_TOKEN', 'from-the-egg');
    try {
        assert.equal((await wingsEnvironment()).API_TOKEN, 'from-the-egg');

        const listed = (await call(owner, 'GET', base())).body.data.find((item) => item.key === 'API_TOKEN');
        assert.equal(listed.conflict, 'defined');
        assert.equal(listed.value, 'abc 123=xyz');
    } finally {
        php('egg-var-del', 'API_TOKEN');
    }

    assert.equal((await wingsEnvironment()).API_TOKEN, 'abc 123=xyz');
    assert.equal((await call(owner, 'GET', base())).body.data.find((item) => item.key === 'API_TOKEN').conflict, null);
});

test('an administrator can block names', async () => {
    const schema = await call(admin, 'GET', '/api/admin/extensions/ptero-envs/settings');
    assert.equal(schema.status, 200, JSON.stringify(schema.body));

    php('settings', JSON.stringify({ blocked_names: ['LD_PRELOAD', 'region'] }));
    try {
        assert.match(errorOf(await call(owner, 'POST', base(), { key: 'LD_PRELOAD', value: '/x.so' })), /An administrator does not allow/);
        // A variable that already has a blocked name stops being set.
        assert.equal('REGION' in (await wingsEnvironment()), false);
        assert.equal((await call(owner, 'GET', base())).body.data.find((item) => item.key === 'REGION').conflict, 'blocked');
    } finally {
        php('settings', JSON.stringify({ blocked_names: [] }));
    }

    assert.equal((await wingsEnvironment()).REGION, 'us');
});

test('a server cannot have more variables than the setting allows', async () => {
    const count = (await call(owner, 'GET', base())).body.data.length;
    php('settings', JSON.stringify({ max_variables: count }));
    try {
        assert.equal((await call(owner, 'GET', base())).body.meta.limit, count);
        assert.match(errorOf(await call(owner, 'POST', base(), { key: 'ONE_TOO_MANY', value: '1' })), /at most/);
    } finally {
        php('settings', JSON.stringify({ max_variables: 50 }));
    }

    assert.equal((await call(owner, 'POST', base(), { key: 'ONE_MORE', value: '1' })).status, 201);
});

test('changes show in the activity log of the server', async () => {
    const response = await call(owner, 'GET', `/api/client/servers/${fixtures.server}/activity?per_page=50`);
    assert.equal(response.status, 200, JSON.stringify(response.body));

    const entries = response.body.data.map((item) => item.attributes).filter((item) => item.properties?.custom === true);
    const created = entries.find((item) => item.properties.variable === 'API_TOKEN' && item.properties.action === 'create');
    assert.ok(created, 'no activity entry for creating API_TOKEN');
    assert.equal(created.event, 'server:startup.edit');
    assert.equal(created.properties.new, 'abc 123=xyz');
    assert.ok(entries.some((item) => item.properties.variable === 'REGION' && item.properties.old === 'eu' && item.properties.new === 'us'));
});

test('a deleted variable is no longer sent to Wings', async () => {
    assert.equal((await call(editor, 'DELETE', `${base()}/${token}`)).status, 204);

    assert.equal('API_TOKEN' in (await wingsEnvironment()), false);
    assert.equal((await call(owner, 'GET', base())).body.data.some((item) => item.key === 'API_TOKEN'), false);
    assert.equal((await call(editor, 'DELETE', `${base()}/${token}`)).status, 404);
});

test('disabling the extension stops the variables, and enabling it brings them back', async () => {
    artisan('p:extension:disable', 'ptero-envs');
    try {
        assert.equal('REGION' in (await wingsEnvironment()), false);
        assert.equal((await call(owner, 'GET', base())).status, 404);
        // The server's own startup configuration is untouched.
        assert.equal((await call(owner, 'GET', `/api/client/servers/${fixtures.server}/startup`)).status, 200);
    } finally {
        artisan('p:extension:enable', 'ptero-envs');
    }

    assert.equal((await wingsEnvironment()).REGION, 'us');
    assert.equal((await call(owner, 'GET', base())).status, 200);
});

test('deleting a server deletes its custom variables', async () => {
    assert.ok(php('count', String(fixtures.server_id)).rows > 0);
    assert.equal(php('delete-server', String(fixtures.server_id)).rows, 0);
});
