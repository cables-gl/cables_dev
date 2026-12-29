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
    logger.info("assembling core");

    const targetDir = webpackHelper.getJsDir(config);
    const buildMode = config.mode || "production";
    const minify = config.options?.hasOwnProperty("minify") ? config.options?.minify : true;

    fs.mkdirSync(targetDir, { "recursive": true });

    if (config.options?.coreFile)
    {
        const coreFile = path.resolve(config.options.coreFile);
        if (!fs.existsSync(coreFile)) throw new Error("coreFile not found: " + coreFile);
        const mapFile = coreFile + ".map";
        const copySourceMap = config.options?.sourcemaps && fs.existsSync(mapFile);
        if (minify) webpackHelper.copyJsFile(config, coreFile, path.join(targetDir, "cables.js"));

        // an already built core is copied instead of built, the combine step reads it from the output folder
        let copyPlugins = [
            {
                "apply": function (compiler)
                {
                    compiler.hooks.afterEmit.tap("CablesWebpackCopyCore", () =>
                    {
                        if (minify) return;
                        fs.copyFileSync(coreFile, path.join(targetDir, "cables.js"));
                        if (copySourceMap) fs.copyFileSync(mapFile, path.join(targetDir, "cables.js.map"));
                    });
                }
            },
            webpackHelper.removeEmptyChunk()
        ];
        if (config.plugins?.core) copyPlugins = copyPlugins.concat(config.plugins.core);
        if (config.plugins?.all) copyPlugins = copyPlugins.concat(config.plugins.all);

        let copyConfig = {
            "name": "core",
            "performance": { "hints": false },
            "mode": buildMode,
            "entry": config.entry,
            "output": { "path": targetDir },
            "plugins": copyPlugins,
            "module": {
                "rules": [
                    {
                        "test": /\.cables/,
                        "type": "json"
                    }
                ]
            }
        };
        if (config.overrides?.core) copyConfig = webpackHelper.mergeConfig(copyConfig, config.overrides.core);
        if (config.overrides?.all) copyConfig = webpackHelper.mergeConfig(copyConfig, config.overrides.all);
        return copyConfig;
    }

    const __coreDir = webpackHelper.getCoreDir(config);
    const __devDir = webpackHelper.getDevDir(config);

    /** @type {Object[]} */
    let plugins = [
        new webpack.BannerPlugin({
            "entryOnly": true,
            "footer": true,
            "raw": true,
            "banner": "\n\nvar CABLES = CABLES || {};" // FIXME: buildInfo?
        }),
        webpackHelper.removeEmptyChunk()
    ];

    if (config.plugins?.core) plugins = plugins.concat(config.plugins.core);
    if (config.plugins?.all) plugins = plugins.concat(config.plugins.all);

    let buildConfig = {
        "name": "core",
        "devtool": (minify && config.options?.sourcemaps) ? "source-map" : false,
        // the core is around 100 KiB, warn when it gets unusually big
        "performance": {
            "maxAssetSize": 1024 * 1024,
            "maxEntrypointSize": 1024 * 1024
        },
        "mode": buildMode,
        "entry": [
            path.join(__coreDir, "src", "core", "index.js")
        ],
        "output": {
            "path": targetDir,
            "filename": "cables.js",
            "library": {
                "name": "CABLES",
                "type": "assign-properties"
            }
        },
        "optimization": {
            "concatenateModules": true,
            "usedExports": true,
            "minimize": minify,
            "minimizer": webpackHelper.getMinimizer()
        },
        "module": {
            "rules": [
                { "sideEffects": false },
                {
                    "test": /\.frag/,
                    "type": "asset/source"
                },
                {
                    "test": /\.vert/,
                    "type": "asset/source"
                },
                {
                    "test": /\.wgsl/,
                    "type": "asset/source"
                },
                {
                    "test": /\.cables/,
                    "type": "json"
                }
            ]
        },
        "plugins": plugins,
        "externals": {
            "socketcluster-client": "commonjs socketcluster-client",
            "jwt-encode": "commonjs jwt-encode"
        },
        "resolve": {
            "alias": {
                "cables-shared-client": path.resolve(
                    __devDir,
                    "shared/client"
                )
            }
        }
    };

    if (config.overrides?.core) buildConfig = webpackHelper.mergeConfig(buildConfig, config.overrides.core);
    if (config.overrides?.all) buildConfig = webpackHelper.mergeConfig(buildConfig, config.overrides.all);

    return buildConfig;
};
