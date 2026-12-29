import path from "path";
import fs from "fs";
import webpack from "webpack";

/**
 * @param {import("./webpack.helper.js").default} webpackHelper
 * @param {import("./webpack.config").CablesWebpackConfig} config
 * @param {Object} patchJson
 * @param {{"log": Function, "error": Function, "warn": Function, "info": Function, "debug": Function}} [logger]
 */
export default (webpackHelper, config, patchJson, logger = console) =>
{

    if (!logger) logger = console;
    logger.info("assembling patchjson");

    const patchFile = config.entry;
    const targetDir = webpackHelper.getJsDir(config);
    const sourceDir = path.resolve(path.dirname(patchFile));
    const buildMode = config.mode || "production";
    const minify = config.options?.hasOwnProperty("minify") ? config.options?.minify : true;

    fs.mkdirSync(targetDir, { "recursive": true });

    const jsonFileName = webpackHelper.getJsonFileName(config);

    let plugins = [
        {
            "apply": function (compiler)
            {
                compiler.hooks.thisCompilation.tap("CablesWebpackPatchJsonPlugin", (compilation) =>
                {
                    compilation.hooks.processAssets.tap({
                        "name": "CablesWebpackPatchJsonPlugin",
                        "stage": webpack.Compilation.PROCESS_ASSETS_STAGE_ADDITIONAL
                    }, () =>
                    {
                        let exportable = webpackHelper.makeExportable(patchJson, []);
                        const replacements = webpackHelper.getAssetReplacements();
                        exportable.ops.forEach((op) =>
                        {
                            if (!op.portsIn) return;
                            op.portsIn.forEach((port) =>
                            {
                                if (Array.isArray(port.value)) port.value = port.value.map((value) => { return replacements.hasOwnProperty(value) ? replacements[value] : value; });
                                else if (port.display === "file" && replacements.hasOwnProperty(port.value)) port.value = replacements[port.value];
                            });
                        });
                        exportable.export = webpackHelper.getExportInfo(patchJson, config.options?.type || "html");
                        exportable = JSON.stringify(exportable, null, minify ? 0 : 4);
                        compilation.emitAsset(
                            jsonFileName,
                            new webpack.sources.RawSource(exportable)
                        );
                    }
                    );
                });
            }
        },
        webpackHelper.removeEmptyChunk()
    ];

    if (config.plugins?.patchjson) plugins = plugins.concat(config.plugins.patchjson);
    if (config.plugins?.all) plugins = plugins.concat(config.plugins.all);

    let buildConfig = {
        "name": "patchjson",
        "performance": {
            "hints": false
        },
        "mode": buildMode,
        "entry": patchFile,
        "output": {
            "path": targetDir
        },
        "plugins": plugins,
        "optimization": {
            "minimize": minify,
            "minimizer": webpackHelper.getMinimizer()
        },
        "module": {
            "rules": [
                {
                    "test": /\.cables/,
                    "type": "json"
                }
            ]
        }
    };
    if (config.overrides?.patchjson) buildConfig = webpackHelper.mergeConfig(buildConfig, config.overrides.patchjson);
    if (config.overrides?.all) buildConfig = webpackHelper.mergeConfig(buildConfig, config.overrides.all);

    return buildConfig;
};
