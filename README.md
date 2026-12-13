<img src="assets/icon.svg" width="64" height="64" alt="">

# ptero-envs

An extension for the [Pterodactyl](https://pterodactyl.io) panel (v2) that gives every server
its own custom environment variables, next to the ones its egg defines. Add a variable on the
server's **Startup** page and the server has it the next time it starts: no egg to edit, and
no other server is affected.

![The Startup page with the egg's variables and, below them, the custom variables of the server](assets/startup.png)

## What it does

- Adds a **Custom Variables** section to the Startup page of each server, below the egg's
  variables. Add a variable, change its value in place, or delete it.
- Sends the variables to Wings with the rest of the server's environment, so the server's
  process reads them like any other environment variable. A change applies the next time the
  server starts.
- Never replaces a variable of the egg or of the Panel. A custom variable only fills a name
  nothing else uses; if the egg later gets a variable of the same name, the egg's is used and
  the custom one is marked **Not set**.
- Records each change in the server's activity log.

## Installing

The extension needs a Panel on version 2.0 and PHP 8.3 or newer.

Download `ptero-envs.zip` from the
[latest release](https://github.com/ericlmao/ptero-envs/releases/latest), then on the panel
host, from the Panel's directory:

```sh
php artisan p:extension:install /path/to/ptero-envs.zip --enable
```

Reload the Panel in the browser afterwards. The extension can be disabled or removed again
under **Admin > Extensions**. Disabling it stops the variables from being set and keeps them
stored; removing it keeps its database table, so installing it again brings them back.

To update, install the newer zip with `--replace`.

## Using it

Open a server, go to **Startup** and choose **New variable**.

- A name is written in capital letters, digits and underscores, and does not start with a
  digit: `API_TOKEN`, `MAX_PLAYERS`. Wings writes every name in capitals, so the Panel asks for
  them that way.
- A value is one line of text of up to 4096 characters, and can be empty.
- These names cannot be used: the ones the server's egg defines, `STARTUP`, `SERVER_MEMORY`,
  `SERVER_IP`, `SERVER_PORT` and `TZ`, which Wings sets itself, anything that starts with
  `P_`, which the Panel keeps for its own variables, and names an administrator has blocked.

A value is saved shortly after you stop typing, as the egg's variables are. Restart the
server for it to take effect.

### Who can use it

The server's owner and administrators can always see and change custom variables. A subuser
needs the Panel's own startup permissions, the same ones that cover the egg's variables:

| Permission | Allows |
| --- | --- |
| `startup.read` | Seeing the custom variables and their values. |
| `startup.update` | Adding, changing and deleting them. Give it together with `startup.read`. |

The extension adds no permissions of its own. Installing it lets every subuser who can already
change a server's startup variables add custom ones to that server.

Values are stored and shown as plain text, like the egg's variables. Anyone who can read the
variables can read a token kept in one.

### Settings

Under **Admin > Extensions > Custom Environment Variables**:

| Setting | Default | |
| --- | --- | --- |
| Custom variables per server | 50 | The most custom variables one server can have. |
| Blocked names | none | Names nobody can use, such as `LD_PRELOAD`. A variable that already has a blocked name stops being set. |

### API

The Startup page uses these Client API endpoints, which an account API key can call too.
`{server}` is the server's identifier or UUID.

| Request | |
| --- | --- |
| `GET /api/client/servers/{server}/extensions/ptero-envs/variables` | List the variables. `meta.limit` is the most the server can have. |
| `POST /api/client/servers/{server}/extensions/ptero-envs/variables` | Add one: `{"key": "API_TOKEN", "value": "abc"}`. |
| `PATCH /api/client/servers/{server}/extensions/ptero-envs/variables/{id}` | Change its value: `{"value": "xyz"}`. |
| `DELETE /api/client/servers/{server}/extensions/ptero-envs/variables/{id}` | Delete it. |

A variable's `conflict` is `null` while the server gets it. Otherwise it says why not:
`defined` (the egg or the Panel defines the name), `blocked` (an administrator blocked it) or
`built_in` (the Panel or Wings keeps it).

## How it works

The Panel builds the environment it sends to Wings in its `EnvironmentService`. The extension
wraps that service and adds the server's rows from its own table, `ext_ptero_envs_variables`,
for every name the environment does not already have. Nothing in the egg or in the server's
own records is changed.

## Developing

The extension itself is the [`ptero-envs`](ptero-envs) folder: the Panel installs a folder
whose name is the extension's id. It builds against the Panel's SDK, which is not published to
npm yet, so clone the Panel into `.panel` at the root of this repository (it is git-ignored):

```sh
git clone --branch 2.0-develop https://github.com/pterodactyl/panel .panel
```

Then, in `ptero-envs/`:

```sh
npm ci
npm run build
npm run typecheck
```

The frontend tests render the components in the Panel's real runtime. Build that once in the
Panel checkout, and again after updating it:

```sh
(cd .panel && npm ci && npm run sdk:testing)
(cd ptero-envs && npm test)
```

The backend is checked against a running Panel. With Docker installed, this starts the
checkout in `.panel` with a throwaway database, installs the built extension into it with
`p:extension:install`, and calls it over HTTP as the browser and Wings do:

```sh
e2e/run.sh
```

`E2E_KEEP=1 e2e/run.sh` leaves that Panel running on <http://127.0.0.1:8765> to look at; the
accounts it made are in `out/fixtures.json`.

To work against a Panel of your own instead, run this from the Panel's directory. It rebuilds
and republishes the extension on every change:

```sh
php artisan p:extension:dev /path/to/this/repository/ptero-envs --enable --watch
```

## Releasing

Set the new `version` in `ptero-envs/extension.json` and `ptero-envs/package.json`, then push
a tag of the same version:

```sh
git tag v1.0.1
git push origin v1.0.1
```

The release gets `ptero-envs.zip` attached. To make the zip by hand, build the extension and
run `node scripts/package.mjs ptero-envs out`, then zip the contents of `out/ptero-envs`.

## License

[GNU General Public License v3.0](LICENSE).
