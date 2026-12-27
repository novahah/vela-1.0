// Keep this parseable by older Node versions so the upgrade message is visible.
const parts = process.versions.node.split('.').map(Number);
if (parts[0] < 22 || (parts[0] === 22 && parts[1] < 24)) {
  console.error('Vela cần Node.js từ phiên bản 22.24.0 trở lên. Phiên bản hiện tại: ' + process.version + '. Hãy cập nhật tại https://nodejs.org/');
  process.exit(1);
}
process.argv[1] = require.resolve('./cli.js');
require('./cli.js');
