/* =========================================================
   منهاج — تشغيل الخادم
   التشغيل:  node serve.js   (أو node server.js)
   ثم افتح:  http://localhost:5173
   لوحة الإدارة: http://localhost:5173/admin
   ========================================================= */
'use strict';

const { startServer } = require('./server.js');

const instance = startServer();
let shuttingDown = false;

function shutdown() {
  if (shuttingDown) return;
  shuttingDown = true;
  try {
    instance.server.close(function () {
      try { instance.db.close(); } catch (e) { /* تجاهل */ }
      process.exit(0);
    });
  } catch (e) {
    process.exit(0);
  }
  setTimeout(function () { process.exit(0); }, 2000).unref();
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
