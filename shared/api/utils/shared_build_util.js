import path from "path";
import { BuildUtil } from "cables-shared-builder";
import utilProvider, { UtilProvider } from "./util_provider.js";

export default class SharedBuildUtil extends BuildUtil
{

    /**
     *
     * @param {UtilProvider} provider
     */
    constructor(provider)
    {
        super();
        this.BUILDABLE_DIR = BuildUtil.BUILDABLE_DIR;
        this.BUILDER_DIR = BuildUtil.BUILDER_DIR;
        this.BUILDER_FILES = BuildUtil.BUILDER_FILES;
        this._utilProvider = provider;
        this._utilProvider.register(UtilProvider.BUILD_UTIL, this);
    }

    get _log()
    {
        return this._utilProvider.getUtil(UtilProvider.LOGGER) || console;
    }

    get _cables()
    {
        return this._utilProvider.getUtil(UtilProvider.CABLES);
    }

    /**
     * @returns {String}
     */
    getBuilderDir()
    {
        return path.join(this._cables.getSourcePath(), "../../shared/builder");
    }

    /**
     * @returns {String}
     */
    getBuildableWebpackConfigFile()
    {
        return path.join(this.getBuilderDir(), BuildUtil.BUILDABLE_WEBPACK_CONFIG_TEMPLATE);
    }

    /**
     * @returns {String}
     */
    getHeadlessRunnerFile()
    {
        return path.join(this.getBuilderDir(), BuildUtil.HEADLESS_RUNNER);
    }
}

new SharedBuildUtil(utilProvider);
