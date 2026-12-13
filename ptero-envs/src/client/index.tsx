import './styles.css';
import { definePterodactylExtension } from '@pterodactyl/sdk';

export default definePterodactylExtension({
    setup({ views }) {
        // The server's Startup page: the egg's variables, then the custom ones below them.
        views.override('server.startup.variables', { load: () => import('./StartupVariables') });
    },
});
