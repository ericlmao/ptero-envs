import type { ViewProps } from '@pterodactyl/sdk';
import CustomVariables from './CustomVariables';

/** A layer over the Startup page's variables: the egg's variables as they are, then the custom ones. */
export default function StartupVariables({ Default }: ViewProps<'server.startup.variables'>) {
    return (
        <>
            <Default />
            <CustomVariables />
        </>
    );
}
