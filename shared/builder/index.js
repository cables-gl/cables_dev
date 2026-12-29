import BuildUtil from "./src/build_util.js";

/**
 *
 * @param {import("./src/webpack/webpack.config.js").CablesWebpackConfig} config
 * @param {{"log": Function, "error": Function, "warn": Function, "info": Function, "debug": Function}} [logger]
 * @returns {Promise<{timings: {name: String, ms: Number}[], assets: {from: String, to: String}[], missingOps: String[], warnings: String[]}>}
 */
async function build(config, logger = console)
{
    const webpackConfig = await import("./src/webpack/webpack.config.js");
    return webpackConfig.build(config, logger);
}

export { BuildUtil, build };
