import path from "node:path";
import { fileURLToPath } from "node:url";
import CopyPlugin from "copy-webpack-plugin";

const root = path.dirname(fileURLToPath(import.meta.url));

export default {
  mode: "production",
  entry: {
    background: "./src/background.js",
    content: "./src/content.js"
  },
  output: {
    path: path.resolve(root, "dist"),
    filename: "[name].js",
    clean: { keep: /^models[\\/]/ },
    chunkLoading: false
  },
  resolve: {
    alias: {
      "@huggingface/transformers$": path.resolve(
        root,
        "node_modules/@huggingface/transformers/dist/transformers.web.js"
      )
    }
  },
  optimization: {
    splitChunks: false,
    runtimeChunk: false
  },
  performance: {
    hints: false
  },
  plugins: [
    new CopyPlugin({
      patterns: [
        { from: path.resolve(root, "manifest.json"), to: "manifest.json" },
        {
          from: path.resolve(root, "node_modules/@huggingface/transformers/LICENSE"),
          to: "LICENSES/transformers-js-Apache-2.0.txt"
        },
        { from: path.resolve(root, "licenses"), to: "LICENSES" }
      ]
    })
  ]
};
