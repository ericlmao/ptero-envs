import './styles.css';
import { definePterodactylExtension } from '@pterodactyl/sdk';
import StartupVariables from './StartupVariables';

export default definePterodactylExtension({
    setup({ views }) {
        // The server's Startup page: the egg's variables, then the custom ones below them.
        // The layer is part of this bundle rather than a chunk loaded on demand: the Panel
        // gives a view five seconds to load and then shows the page without it, so a second
        // download would be a second chance for the section to go missing.
        views.override('server.startup.variables', StartupVariables);
    },
});
