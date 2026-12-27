#!/usr/bin/env node
// Linux packaging host: node scripts/release/package.mjs (requires bsdtar).
// Use a clean, credential-free build. No builds, package installs or network calls here.
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';

const scripts = import.meta.dirname;
const root = path.resolve(scripts, '../..');
const cli = path.join(root, 'cli');
const dist = path.join(root, 'dist');
const json = file => JSON.parse(fs.readFileSync(file, 'utf8'));
const pkg = json(path.join(cli, 'package.json'));
const version = pkg.version;
if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error('Phiên bản phát hành không hợp lệ.');
const folder = `vela-${version}`;
const [major, minor] = process.versions.node.split('.').map(Number);
if (process.platform !== 'linux' || major < 22 || (major === 22 && minor < 24)) {
  throw new Error('Hãy đóng gói trên Linux với Node.js từ 22.24.0 trở lên và bsdtar.');
}
for (const dir of [root, cli, path.join(cli, 'app')]) {
  const file = path.join(dir, 'package.json');
  if (!fs.existsSync(file) || json(file).version !== version) {
    throw new Error(`Cần phiên bản ${version} trong ${path.relative(root, file)}. Hãy tạo bản dựng CLI cùng phiên bản trước khi đóng gói.`);
  }
}
execFileSync('bsdtar', ['--version']);

// Copy only the release entry points, not the checkout or a developer's entire
// node_modules. Reject links rather than accidentally traversing a local home.
const privateName = /^(?:\.env.*|\.npmrc|\.git|\.cache|\.build-home|\.vela|\.ssh|\.aws|\.config|\.bin|\.package-lock\.json|\.DS_Store|jwt-secret|cli-secret|machine-id|credentials(?:\.json)?|auth\.json|tokens?\.json|db\.json|\.oauth-session\.json|\.engine-token\.txt|\.tmp-.*)$/i;
const omitFile = /\.(?:sqlite3?|db)(?:[.-].*)?$|\.(?:log|pid|tgz|pem|key|pfx|p12|map|nft\.json|node|so(?:\.\d+)*|dll|dylib|exe)$/i;
const skipPackages = /(?:^|\/)node_modules\/(?:@next\/swc-[^/]+|@img|sharp|better-sqlite3|@esbuild|esbuild)$/;
const platformFiles = {
  windows: ['src/cli/tray/trayWin.js', 'src/cli/tray/tray.ps1', 'src/cli/tray/icon.ico'],
  linux: ['src/cli/tray/thinkingBadge.py', 'src/cli/tray/icon.png'],
};
const separateFiles = new Set(Object.values(platformFiles).flat().map(f => path.join(cli, f)));
function copy(src, dest, dependency = false) {
  const name = path.basename(src);
  if (privateName.test(name) || omitFile.test(name) || skipPackages.test(src)) return;
  if (dependency && name === 'node_modules') return;
  if (name === 'traybin' && path.basename(path.dirname(src)) === 'systray2') return;
  if (src.endsWith('/.next-cli-build/cache')) return;
  const stat = fs.lstatSync(src);
  if (stat.isDirectory()) {
    fs.mkdirSync(dest, { recursive: true });
    for (const child of fs.readdirSync(src)) {
      const source = path.join(src, child);
      if (!separateFiles.has(source) && !source.endsWith('/node_modules/open/xdg-open')) {
        copy(source, path.join(dest, child), dependency);
      }
    }
  } else if (stat.isFile()) {
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    // Next embeds the build directory and its tracing root in generated config.
    if (src.startsWith(`${cli}/app/`) && !src.includes('/node_modules/') && /\.(?:js|json|mjs|cjs|html)$/.test(name)) {
      const text = fs.readFileSync(src, 'utf8');
      const portable = text.replaceAll(root, '.').replaceAll(`"${path.dirname(root)}"`, '".."');
      if (portable.includes(path.dirname(root) + '/')) throw new Error(`Còn đường dẫn của máy đóng gói trong ${path.relative(cli, src)}`);
      fs.writeFileSync(dest, portable);
    } else {
      fs.copyFileSync(src, dest);
    }
  } else {
    throw new Error(`Không hỗ trợ liên kết hoặc tệp đặc biệt: ${path.relative(root, src)}`);
  }
}

// Follow the installed npm layout, preserving both nested and hoisted versions.
const visited = new Set();
function dependencies(from, manifest, stage) {
  const optional = manifest.optionalDependencies ?? {};
  for (const name of Object.keys({ ...manifest.dependencies, ...optional })) {
    if (!/^(?:@[\w.-]+\/)?[\w-][\w.-]*$/.test(name)) throw new Error(`Tên gói không hợp lệ: ${name}`);
    const lookup = createRequire(path.join(from, 'package.json')).resolve.paths(name);
    const dir = lookup.filter(p => p.startsWith(cli + '/')).map(p => path.join(p, name))
      .find(p => fs.existsSync(path.join(p, 'package.json')));
    if (!dir) {
      if (Object.hasOwn(optional, name)) continue;
      throw new Error(`Thiếu ${name}. Hãy cài các thư viện cần thiết trong thư mục cli trước khi đóng gói.`);
    }
    if (visited.has(dir)) continue;
    visited.add(dir);
    const dest = path.join(stage, path.relative(cli, dir));
    copy(dir, dest, true);
    dependencies(dir, json(path.join(dir, 'package.json')), stage);
  }
}

function validate(stage) {
  const build = 'app/.next-cli-build';
  for (const entry of ['app/server.js', 'app/custom-server.js', 'app/node_modules/sql.js/dist/sql-wasm.wasm',
    `${build}/BUILD_ID`, `${build}/server/app/api/v1/chat/completions/route.js`,
    `${build}/server/app/api/v1/messages/route.js`, 'app/src/mitm/server.js']) {
    if (!fs.statSync(path.join(stage, entry), { throwIfNoEntry: false })?.size) throw new Error(`Tệp bị thiếu hoặc trống: ${entry}`);
  }
  for (const entry of [`${build}/static`, 'app/public']) {
    if (!fs.readdirSync(path.join(stage, entry)).length) throw new Error(`Thư mục trống: ${entry}`);
  }
  for (const [dir, names] of [['', Object.keys(pkg.dependencies)], ['app', ['next', 'open', 'sql.js', 'undici']]]) {
    const local = createRequire(path.join(stage, dir, 'package.json'));
    for (const name of names) {
      if (!local.resolve(name).startsWith(stage + '/')) throw new Error(`Gói phát hành thiếu thư viện: ${name}`);
    }
  }
}

fs.mkdirSync(dist, { recursive: true });
const temp = fs.mkdtempSync(path.join(dist, '.stage-'));
const stage = path.join(temp, folder);
try {
  for (const entry of ['cli.js', 'package.json', 'LICENSE', 'src/cli',
    'app/server.js', 'app/custom-server.js', 'app/package.json', 'app/.next-cli-build',
    'app/node_modules', 'app/public', 'app/src', 'app/open-sse']) {
    copy(path.join(cli, entry), path.join(stage, entry));
  }
  copy(path.join(scripts, 'launch.cjs'), path.join(stage, 'launch.cjs'));
  if (fs.existsSync(path.join(cli, 'README.md'))) copy(path.join(cli, 'README.md'), path.join(stage, 'README.md'));
  // Windows uses PowerShell, not systray2 or its transitive dependencies.
  const { systray2, ...commonOptional } = pkg.optionalDependencies ?? {};
  dependencies(cli, { ...pkg, optionalDependencies: commonOptional }, stage);
  validate(stage);
  const checksums = [];
  const outputs = [];
  for (const target of ['windows', 'linux']) {
    const linux = target === 'linux';
    const launcher = linux ? 'vela' : 'vela.cmd';
    const start = linux ? './vela' : '.\\vela.cmd';
    const eol = linux ? '\n' : '\r\n';
    const file = path.join(stage, launcher);
    fs.writeFileSync(file, fs.readFileSync(path.join(scripts, launcher), 'utf8').replace(/\r?\n/g, eol));
    for (const entry of platformFiles[target]) copy(path.join(cli, entry), path.join(stage, entry));
    if (linux) {
      fs.chmodSync(file, 0o755);
      const xdg = 'app/node_modules/open/xdg-open';
      if (fs.existsSync(path.join(cli, xdg))) copy(path.join(cli, xdg), path.join(stage, xdg));
      const tray = 'node_modules/systray2/traybin/tray_linux_release';
      if (systray2 && fs.existsSync(path.join(cli, tray))) {
        dependencies(cli, { optionalDependencies: { systray2 } }, stage);
        copy(path.join(cli, tray), path.join(stage, tray));
        fs.chmodSync(path.join(stage, tray), 0o755);
      } else console.warn('Thiếu tiện ích systray2 cho Linux. Vela vẫn chạy nhưng không có biểu tượng trên khay hệ thống.');
    }
    const guide = [`Vela ${version} — Hướng dẫn sử dụng trên ${linux ? 'Linux' : 'Windows'}`, '',
      '1. Cài Node.js từ phiên bản 22.24.0 trở lên tại https://nodejs.org/ nếu máy chưa có.',
      '   Sau khi cài, mở lại cửa sổ dòng lệnh và chạy node --version để kiểm tra.',
      '2. Giải nén toàn bộ gói. Giữ nguyên cấu trúc thư mục.',
      '   Không cần chạy npm install hay cài Vela trên toàn hệ thống.',
      '3. Trước lần chạy đầu tiên, hãy đặt mật khẩu riêng bằng biến môi trường INITIAL_PASSWORD.',
      linux ? '4. Mở cửa sổ dòng lệnh trong thư mục đã giải nén và chạy ./vela.'
        : '4. Mở PowerShell trong thư mục đã giải nén và chạy .\\vela.cmd hoặc nhấp đúp vào vela.cmd.',
      '5. Mở bảng điều khiển tại http://127.0.0.1:20128/dashboard', '',
      `Xem trợ giúp: ${start} --help`, `Chạy không mở trình duyệt: ${start} --no-browser`,
      'Từ 1.0.1, bảng điều khiển thông báo khi có bản ổn định mới trên GitHub. Không tự cài đặt.',
      'Đặt VELA_CHECK_UPDATES=0 trước khi khởi chạy để tắt kiểm tra. Sao lưu dữ liệu trước khi nâng cấp.',
      'Nhấn Ctrl+C để dừng máy chủ trong cửa sổ dòng lệnh.',
      `Thư mục dữ liệu mặc định: ${linux ? '~/.vela' : '%APPDATA%\\vela'}`,
      'Để đổi thư mục dữ liệu, đặt biến môi trường DATA_DIR thành đường dẫn tuyệt đối.',
      linux ? 'Khay hệ thống là tùy chọn và cần môi trường đồ họa cùng thư viện AppIndicator.'
        : 'Biểu tượng khay hệ thống dùng PowerShell có sẵn trên Windows.', ''];
    fs.writeFileSync(path.join(stage, 'HUONG-DAN.txt'), guide.join(eol));
    const name = `${folder}-${target}.${linux ? 'tar.gz' : 'zip'}`;
    const format = linux ? ['-czf', name] : ['-cf', name, '--format', 'zip'];
    execFileSync('bsdtar', [...format, '--uid', '0', '--gid', '0', '--uname', 'root', '--gname', 'root',
      '--no-xattrs', '--no-acls', '--no-fflags', folder], { cwd: temp, stdio: 'inherit' });
    fs.unlinkSync(file);
    for (const entry of platformFiles[target]) fs.unlinkSync(path.join(stage, entry));
    const hash = createHash('sha256');
    for await (const chunk of fs.createReadStream(path.join(temp, name))) hash.update(chunk);
    checksums.push(`${hash.digest('hex')}  ${name}`);
    outputs.push(name);
  }
  fs.writeFileSync(path.join(temp, 'SHA256SUMS'), checksums.join('\n') + '\n');
  for (const name of [...outputs, 'SHA256SUMS']) {
    fs.renameSync(path.join(temp, name), path.join(dist, name));
    console.log(`dist/${name}`);
  }
} finally {
  fs.rmSync(temp, { recursive: true, force: true });
}
