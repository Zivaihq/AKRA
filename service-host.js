#!/usr/bin/env node
/* AKRA Node service host: runs the local HTTP servers, OpenMausBot, FreeLLMAPI,
   agent SDK and IPC handlers without Electron. Swift owns the native windows. */
'use strict';
const Module = require('module');
const path = require('path');
const compat = require('./native/electron-compat');
const origLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (request === 'electron') return compat;
  if (request === 'electron-updater') return {};
  return origLoad.apply(this, arguments);
};
if (process.env.AKRA_HOST_PORT !== '0') compat.startRpcServer(process.env.AKRA_HOST_PORT || 54323);
require(path.join(__dirname, 'native', 'host-main.js'));
process.on('uncaughtException', (error) => {
  console.error('[akra-host] uncaught:', error && error.stack || error);
});
process.on('unhandledRejection', (error) => {
  console.error('[akra-host] unhandled:', error && error.stack || error);
});
