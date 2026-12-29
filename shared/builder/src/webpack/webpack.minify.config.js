import path from "path";
import fs from "fs";
import uglify from "uglify-js";
import jsonfile from "jsonfile";

/**
 * @param {import("./webpack.helper.js").default} webpackHelper
 * @param {import("./webpack.config").CablesWebpackConfig} config
 * @param {Object} patchJson
 * @param {{"log": Function, "error": Function, "warn": Function, "info": Function, "debug": Function}} [logger]
 */
export default (webpackHelper, config, patchJson, logger = console) =>
{
    if (!logger) logger = console;

    const patchFile = config.entry;

    const targetDir = webpackHelper.getJsDir(config);
    const buildMode = config.mode || "production";
    const doMinify = config.options?.hasOwnProperty("minify") ? config.options.minify : true;
    const sourceMap = config.options?.hasOwnProperty("sourcemaps") ? config.options.sourcemaps : false;
    const combineJs = config.options?.hasOwnProperty("combinejs") ? config.options.combinejs : true;

    fs.mkdirSync(targetDir, { "recursive": true });

    let plugins = [
        {
            "apply": function (compiler)
            {
                compiler.hooks.make.tapPromise("CablesWebpackMinifyPlugin", async (compilation) =>
                {
                    if (doMinify)
                    {
                        // ops and built corelibs are minified by webpack, already built files are read from their source and written minified, like on the web
                        const depFiles = webpackHelper.getCopiedJsFiles();
                        for (let i = 0; i < depFiles.length; i++)
                        {
                            const file = depFiles[i].target;
                            const sourceFile = depFiles[i].source;
                            const toMinify = fs.readFileSync(sourceFile, "utf8");
                            fs.mkdirSync(path.dirname(file), { "recursive": true });

                            // an existing map (core) is passed on, so the new map still points to the sources
                            let sourceMapOptions = false;
                            if (sourceMap)
                            {
                                sourceMapOptions = {
                                    "filename": path.basename(file),
                                    "url": path.basename(file) + ".map"
                                };
                                if (fs.existsSync(sourceFile + ".map")) sourceMapOptions.content = fs.readFileSync(sourceFile + ".map", "utf8");
                            }

                            const result = uglify.minify(toMinify, {
                                "compress": false,
                                "mangle": true,
                                "module": depFiles[i].module,
                                "output": { "comments": false },
                                "sourceMap": sourceMapOptions
                            });
                            if (result.error)
                            {
                                logger.warn("failed to minify " + sourceFile + ", copied unminified (" + result.error.message + ")");
                                fs.copyFileSync(sourceFile, file);
                                continue;
                            }

                            fs.writeFileSync(file, result.code, "utf8");
                            if (sourceMap && result.map) fs.writeFileSync(file + ".map", result.map, "utf8");
                            logger.debug("minified", file);
                        }

                        const jsonFileName = webpackHelper.getJsonFileName(config);
                        if (!combineJs)
                        {
                            const json = await jsonfile.readFile(path.resolve(targetDir, jsonFileName));
                            await jsonfile.writeFile(path.resolve(targetDir, jsonFileName), json);
                        }

                    }
                });
            }
        },
        webpackHelper.removeEmptyChunk()
    ];

    if (config.plugins?.minify) plugins = plugins.concat(config.plugins.minify);
    if (config.plugins?.all) plugins = plugins.concat(config.plugins.all);

    let buildConfig = {
        "name": "minify",
        "mode": buildMode,
        "entry": patchFile,
        "output": {
            "path": targetDir
        },
        "plugins": plugins,
        "module": {
            "rules": [
                {
                    "test": /\.cables/,
                    "type": "json"
                }
            ]
        },
        "dependencies": ["core", "patchjson"]
    };
    if (config.overrides?.minify) buildConfig = webpackHelper.mergeConfig(buildConfig, config.overrides.minify);
    if (config.overrides?.all) buildConfig = webpackHelper.mergeConfig(buildConfig, config.overrides.all);

    return buildConfig;
};
