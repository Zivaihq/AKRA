/* Gives the bundled OpenMausBot server the Electron utilityProcess.parentPort
   shape it expects, backed by Node's normal child IPC channel. */
'use strict';
if (!process.parentPort) {
  process.parentPort = {
    on(event, cb) {
      if (event !== 'message') return;
      process.on('message', (msg) => { try { cb({ data: msg }); } catch (_) {} });
    },
    postMessage(msg) { try { process.send(msg); } catch (_) {} },
  };
}
