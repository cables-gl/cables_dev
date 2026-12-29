import fs from "fs";
import path from "path";
import webpack from "webpack";
import BuildUtil from "../build_util.js";

/**
 * @param {import("./webpack.helper.js").default} webpackHelper
 * @param {import("./webpack.config").CablesWebpackConfig} config
 * @param {Object} patchJson
 * @param {{"log": Function, "error": Function, "warn": Function, "info": Function, "debug": Function}} [logger]
 */
export default (webpackHelper, config, patchJson, logger = console) =>
{
    if (!logger) logger = console;
    logger.info("assembling assets");

    const patchFile = config.entry;
    const sourceDir = webpackHelper.getAssetSourceDir(config);
    const targetDir = webpackHelper.getAssetDir(config);
    const buildMode = config.mode || "production";
    const minify = config.options?.hasOwnProperty("minify") ? config.options?.minify : true;
    const assetsMode = config.options?.assets || "auto";

    const warnings = webpackHelper.getAssetWarnings();

    /** @type {{from: String, to: String}[]} */
    let patterns = [];
    if (assetsMode !== "none") patterns = [...webpackHelper.getAssetFiles()];
    if (fs.existsSync(sourceDir) && assetsMode === "all")
    {
        const usedSources = patterns.map((pattern) => { return pattern.from; });
        const usedNames = patterns.map((pattern) => { return pattern.to; });
        let relativeFiles = config.options?.assetFiles;
        // assetDir can contain the files of other patches
        if (!relativeFiles && config.options?.assetDir) throw new Error("options.assetDir with all assets needs options.assetFiles");
        if (!relativeFiles) relativeFiles = fs.readdirSync(sourceDir, { "recursive": true });
        const allFiles = [];
        relativeFiles.forEach((relativeFile) =>
        {
            relativeFile = path.normalize(relativeFile);
            if (relativeFile.startsWith("..") || path.isAbsolute(relativeFile)) return;
            const parts = relativeFile.split(path.sep);
            if (parts[0] === "library") return;
            if (parts.includes("_exports")) return;
            if (parts.includes("_screenshots")) return;
            if (parts.some((part) => { return part.startsWith("."); })) return;

            const file = path.join(sourceDir, relativeFile);
            if (fs.existsSync(file) && fs.statSync(file).isFile()) allFiles.push(file);
        });
        allFiles.forEach((file) =>
        {
            const name = path.relative(sourceDir, file).split(path.sep).join(config.options?.type === BuildUtil.BUILD_TYPE_PATCH ? "/" : "_");
            if (usedSources.includes(file) || usedNames.includes(name)) return;
            usedNames.push(name);
            patterns.push({ "from": file, "to": name });
        });
    }

    if (config.options?.type === BuildUtil.BUILD_TYPE_PATCH)
    {
        webpackHelper.getOps().forEach((op) =>
        {
            const opJson = JSON.parse(fs.readFileSync(path.join(op.dir, op.name + ".json"), "utf8"));
            (opJson.libs || []).forEach((lib) =>
            {
                if (!lib.startsWith("/assets/") || !lib.endsWith(".js")) return;
                const from = webpackHelper.getLibFile(config, lib).file;
                const to = lib.substring("/assets/".length);
                if (!fs.existsSync(from) || patterns.some((pattern) => { return pattern.to === to; })) return;
                patterns.push({ "from": from, "to": to });
            });
        });
    }
    webpackHelper.setExportedAssets(patterns);

    /** @type {Object[]} */
    let plugins = [webpackHelper.removeEmptyChunk()];
    if (patterns.length > 0)
    {
        fs.mkdirSync(targetDir, { "recursive": true });

        plugins.push(
            {
                "apply": function (compiler)
                {
                    compiler.hooks.afterEmit.tap("CablesWebpackCopyAssets", () =>
                    {
                        patterns.forEach((pattern) =>
                        {
                            const target = path.join(targetDir, pattern.to);
                            fs.mkdirSync(path.dirname(target), { "recursive": true });
                            fs.copyFileSync(pattern.from, target);
                        });
                        logger.info("copied " + patterns.length + " assets");
                    });
                }
            }
        );

        if (config.plugins?.assets) plugins = plugins.concat(config.plugins.assets);
        if (config.plugins?.all) plugins = plugins.concat(config.plugins.all);
    }

    if (warnings.length > 0)
    {
        plugins.push({
            "apply": function (compiler)
            {
                compiler.hooks.thisCompilation.tap("CablesWebpackAssetsWarnings", (compilation) =>
                {
                    warnings.forEach((warning) => { compilation.warnings.push(new webpack.WebpackError(warning)); });
                });
            }
        });
    }

    // remove empty assets folder
    let outputPath = path.resolve(config.output.path);
    if (patterns.length > 0) outputPath = targetDir;

    let buildConfig = {
        "name": "assets",
        "performance": {
            "hints": false
        },
        "mode": buildMode,
        "entry": patchFile,
        "plugins": plugins,
        "output": {
            "path": outputPath
        },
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

    if (config.overrides?.assets) buildConfig = webpackHelper.mergeConfig(buildConfig, config.overrides.assets);
    if (config.overrides?.all) buildConfig = webpackHelper.mergeConfig(buildConfig, config.overrides.all);

    return buildConfig;
};
