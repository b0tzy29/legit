const path = require('path');
const CopyPlugin = require('copy-webpack-plugin');
const MiniCssExtractPlugin = require('mini-css-extract-plugin');

const OUT = path.resolve(__dirname, 'dist');

// Chrome's extension CSP bans eval, so we can't use webpack's default dev
// source-map mode ('eval'). cheap-module-source-map writes separate .map
// files instead — safe under MV3 and still gives useful stack traces.
const DEVTOOL = 'cheap-module-source-map';

// Background service worker — runs in a web worker context (no DOM).
const backgroundConfig = {
  name: 'background',
  entry: { background: './src/background/service-worker.js' },
  output: { path: OUT, filename: '[name].js', clean: true },
  devtool: DEVTOOL,
  target: 'webworker',
  resolve: { extensions: ['.js'] },
  plugins: [
    new CopyPlugin({
      patterns: [
        { from: 'manifest.json' },
        { from: 'styles/panel.css', to: 'panel.css' },
      ],
    }),
  ],
};

// Content script + popup — run in browser page/tab contexts (full DOM access).
const frontendConfig = {
  name: 'frontend',
  entry: {
    content: './src/content/index.js',
    popup: './src/popup/popup.js',
  },
  output: { path: OUT, filename: '[name].js', clean: false },
  devtool: DEVTOOL,
  target: 'web',
  module: {
    rules: [
      { test: /\.css$/, use: [MiniCssExtractPlugin.loader, 'css-loader'] },
    ],
  },
  plugins: [
    new MiniCssExtractPlugin({ filename: '[name].css' }),
    new CopyPlugin({
      patterns: [
        // popup.html lands at project root so manifest's "popup.html" resolves correctly
        { from: 'src/popup/popup.html', to: '../popup.html' },
      ],
    }),
  ],
  resolve: { extensions: ['.js'] },
};

module.exports = [backgroundConfig, frontendConfig];
