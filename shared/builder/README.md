# cables builder

```
   _ ____       ________  ___________             ______      ______
._(//   /   ___)\_     /(_\___      /(___        /     /     /     /
|     _/___)\ _  /        _  /          /______)/    _/(___ /     /(_____..___
|_    \/      / _         /_/    _/   _//      /    _)     / ____        ||  //
 /          _/  /        /_\     \    \(      /     \    _/   _ /       _||_/
/___________)__/        __________\____________\______       \\/________)diP
- ------------/________/------------------------------\_______\------------- -

```

A set of webpack configs to build a cables [patch export](https://cables.gl/docs/4_export_embed/dev_embed/export_standalone/export_standalone)
into a html website with webpack, like the "html" export on [cables.gl](https://cables.gl).

## Usage

Export your patch as a buildable patch export using [cables-cli](https://github.com/cables-gl/cables-cli), the "Buildable" option
in the export tab on [cables.gl](https://cables.gl) or "Export buildable patch" in cables standalone:

```
cables export -t patch --buildable -d ./export -p PATCHID
```

The export contains `build/` with the core, the core and extension ops (`build/ops/`), libs and corelibs of the patch,
a copy of the builder in `build/builder/` as well as a `package.json` and `webpack.config.js` to build it into `build/dist`.
Everything outside of `build/` is a normal patch export, the patch's own ops stay in `ops/`:

```
cd export/build
npm install
npm run build            # html export
npm run build:headless   # headless export to run with node, see type below
```

Every export brings the builder it was made with, so it builds the same way later on. `package.json` lists the
dependencies of the builder (webpack and its plugins), they are installed from npm.

Build options can be set from the command line with webpack's `--env`, e.g. `npm run build -- --env minify=false --env flat`.

### Own configs

To use the builder in your own project, copy `build/builder/` of an export (or this folder) into it, install the
dependencies from its `package.json` and import it in your `webpack.config.js`:

```js
import { cablesBuildConfig } from "./builder/src/webpack/webpack.config.js";

export default () => {
    return cablesBuildConfig({
        mode: "production",
        entry: "./export", // folder containing one .cables file, or directly point to the .cables file
        output: {
            path: "./dist",
        },
        options: {
            minify: true,
            combinejs: true,
        },
    });
};
```

Then run `npx webpack`. The ops used in the patch have to be in the `ops/` folder next to the `.cables` file or in `options.opsDirs`,
see below for other options. To build from code without webpack-cli, `build(config, logger)` of `builder/index.js` runs the
build with the webpack the builder uses.

### Config

All keys with their defaults, only `entry` and `output.path` are required:

```js
cablesBuildConfig({
    mode: "production", // webpack mode
    entry: "./export", // the export folder, or the .cables file in it
    output: {
        path: "./build", // target folder of the build
    },
    options: {
        type: "html", // "html" or "headless"

        // see export options of cables-cli
        index: true,
        jsonfilename: undefined,
        combinejs: true,
        flat: false,
        assets: "auto",
        minify: true,
        sourcemaps: false,
        minifyglsl: true,

        // build
        loglevel: "info", // "error", "warn", "info", "verbose" or "debug"
        clean: false, // remove the output folder before building
        install: true, // headless only: run npm install in the output folder when ops have npm dependencies

        // code lookup
        opsDirs: [], // additional op directories
        coreFile: "build/cables.js",
        coreDir: undefined, // local dir of the cables repository to build core and corelibs from
        libsDir: "build/libs", // folder with the libs ops are using
        corelibsDir: "build/corelibs", // folder with corelibs (<name>.js)
        assetLibraryDir: undefined, // folder of the asset library
        devDir: undefined, // checkout of cables_dev
    },
    // additional webpack plugins per build-step
    // steps are:
    //  all, core, ops, dependencies, assets, files, patchjson, combine, minify, html, headless
    plugins: {
        all: [],
    },
    // webpack config values to override per build step, same steps as above
    overrides: {
        all: {},
    },
});
```

## Development (in cables_dev/shared/builder)

`webpack.config.js` in this folder is a dev config.

to use the example config to build into ../../gen/build

```
cables export -t patch --allops -d ../../gen/export PATCHID
npm run build
```
