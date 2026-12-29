import path from "path";
import jsonfile from "jsonfile";
import fs from "fs";

/**
 * @param {import("./webpack.helper.js").default} webpackHelper
 * @param {import("./webpack.config").CablesWebpackConfig} config
 * @param {Object} patchJson
 * @param {{"log": Function, "error": Function, "warn": Function, "info": Function, "debug": Function}} [logger]
 */
export default (webpackHelper, config, patchJson, logger = null) =>
{
    if (!logger) logger = console;
    logger.info("assembling dependencies");

    const targetDir = webpackHelper.getJsDir(config);
    const buildMode = config.mode || "production";
    const minify = config.options?.hasOwnProperty("minify") ? config.options?.minify : true;

    fs.mkdirSync(targetDir, { "recursive": true });

    // only look for checkouts when libs are not given as folders
    const corelibsDir = config.options?.corelibsDir ? path.resolve(config.options.corelibsDir) : null;

    // collect opdependencies
    const usedOps = webpackHelper.getOps();
    const allOps = usedOps.concat(webpackHelper.getDependencyOps());

    let coreLibs = [];
    allOps.forEach((op) =>
    {
        const file = path.join(op.dir, op.name + ".json");
        const opJson = jsonfile.readFileSync(file);
        const isUsed = usedOps.includes(op);
        if (isUsed && opJson.libs)
        {
            opJson.libs.forEach((lib) =>
            {
                const libFile = webpackHelper.getLibFile(config, lib);
                const targetFile = webpackHelper.getFileInside(targetDir, libFile.name);
                webpackHelper.copyJsFile(config, libFile.file, targetFile);
                webpackHelper.addOpDependency(libFile.name);
            });
        }
        if (opJson.dependencies)
        {
            for (let i = 0; i < opJson.dependencies.length; i++)
            {
                const dependency = opJson.dependencies[i];
                const validTypes = ["commonjs", "module"];
                if (validTypes.includes(dependency.type))
                {
                    const isRemote = /^https?:\/\//i.test(dependency.src);
                    if (isRemote)
                    {
                        webpackHelper.addOpDependency(dependency.src, dependency.type, dependency.export);
                    }
                    else
                    {
                        const sourceFile = webpackHelper.getFileInside(path.dirname(file), dependency.src);
                        const targetFile = webpackHelper.getFileInside(targetDir, dependency.src);
                        webpackHelper.copyJsFile(config, sourceFile, targetFile, dependency.type === "module");
                        webpackHelper.addOpDependency(path.basename(dependency.src), dependency.type, dependency.export);
                    }
                }
            }
        }
        if (isUsed && opJson.coreLibs)
        {
            coreLibs = coreLibs.concat(opJson.coreLibs);
            webpackHelper.addCoreLibs(coreLibs);
        }
    });

    coreLibs = [...new Set(coreLibs)];
    if (coreLibs.length === 0) return [];

    // already built corelibs are used like on the web, the minify step creates their sourcemaps
    if (corelibsDir)
    {
        coreLibs.forEach((namespace) =>
        {
            const sourceFile = webpackHelper.getFileInside(corelibsDir, namespace + ".js");
            if (!fs.existsSync(sourceFile)) throw new Error("corelib " + namespace + " not found in " + corelibsDir);
            webpackHelper.copyJsFile(config, sourceFile, path.join(targetDir, namespace + ".js"));
        });
        return [];
    }
    const __coreDir = webpackHelper.getCoreDir(config);

    // corelibs build
    const getEntryFile = function (arr, namespace)
    {
        let entryFile = "index.js";
        const possibleEntryFiles = ["index.js", namespace + ".js"];
        const names = [];
        for (let i = 0; i < arr.length; i++)
        {
            const dirent = arr[i];
            const fileName = dirent.name;
            if (!dirent.isDirectory() && !fileName.startsWith(".") && fileName.endsWith(".js"))
            {
                names.push(dirent.name);
            }
        }
        if (names.includes("index.js"))
        {
            entryFile = "index.js";
        }
        else
        {
            entryFile = names.find((name) => { return possibleEntryFiles.includes(name); });
        }
        return entryFile;
    };

    /** @type {Object<String, Object>} */
    const entries = {};
    let needsThree = false;
    coreLibs.forEach((namespace) =>
    {
        const dirContent = fs.readdirSync(path.join(__coreDir, "src", "corelibs", namespace), { "withFileTypes": true });

        const namespaceEntryFile = getEntryFile(dirContent, namespace);
        const namespaceParts = namespace.split("_");

        let libraryNamespace = "CABLES";
        if (namespaceParts.length > 1)
        {
            libraryNamespace = "";
            namespaceParts.pop();
            namespaceParts.forEach((part, i) =>
            {
                if (i > 0) libraryNamespace += ".";
                libraryNamespace += part.toUpperCase();
            });
        }
        if (libraryNamespace.startsWith("THREE.")) needsThree = true;

        entries[namespace] = {
            "import": path.resolve(__coreDir, "src", "corelibs", namespace, namespaceEntryFile),
            "library": {
                "name": libraryNamespace.toUpperCase(),
                "type": "assign-properties"
            }
        };
    });

    const libraryExternals = {
        "cables": "CABLES",
        "cables-shared-client": "CABLES.SHARED"
    };
    if (needsThree) libraryExternals.three = "THREE";

    let plugins = [];
    if (config.plugins?.dependencies) plugins = plugins.concat(config.plugins.dependencies);
    if (config.plugins?.all) plugins = plugins.concat(config.plugins.all);

    let defaultConfig = {
        "name": "dependencies",
        "entry": entries,
        "output": {
            "path": targetDir,
            "filename": "[name].js"
        },
        "externals": libraryExternals,
        // core libs are a few KiB up to ~250 KiB (cgl), warn when one gets unusually big
        "performance": {
            "maxAssetSize": 1024 * 1024,
            "maxEntrypointSize": 1024 * 1024
        },
        "mode": buildMode,
        "devtool": (minify && config.options?.sourcemaps) ? "source-map" : false,
        "optimization": {
            "concatenateModules": true,
            "usedExports": true,
            "minimize": minify,
            "minimizer": webpackHelper.getMinimizer()
        },
        "module": {
            "rules": [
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
        "resolve": {
            "extensions": [".json", ".js", ".jsx"]
        }
    };

    if (config.overrides?.dependencies) defaultConfig = webpackHelper.mergeConfig(defaultConfig, config.overrides.dependencies);
    if (config.overrides?.all) defaultConfig = webpackHelper.mergeConfig(defaultConfig, config.overrides.all);

    return [defaultConfig];
};
