/** Checks an image a licensed administrator wants to install, and writes out the exact host commands. It never fetches or stores images. */
const DISK = /^(hd|virtio|virtide|scsi|sata|lsi|megasas)[a-z]+\.qcow2$|^cdrom\.iso$|^kernel\.img$/;
const q = s => `'${s.replace(/'/g, `'\\''`)}'`;

export function checkImage({ kind = 'qemu', folder = '', files = [] }, templates) {
  folder = String(folder).trim(); files = (Array.isArray(files) ? files : []).map(f => String(f).trim()).filter(Boolean).slice(0, 26); const issues = [], add = (level, code, params = {}) => issues.push({ level, code, params }), cmds = [];
  const FIX = '/opt/unetlab/wrappers/unl_wrapper -a fixpermissions';
  if (!files.length) add('error', 'IMG_NO_FILES');
  if (kind === 'qemu') {
    if (!/^[A-Za-z0-9._-]+-[A-Za-z0-9._-]+$/.test(folder)) add('error', 'IMG_FOLDER_FORMAT', { folder });
    if (templates && folder.includes('-')) { const t = templates.filter(t => folder.startsWith(t.id + '-')).sort((a, b) => b.id.length - a.id.length)[0]; if (!t) add('error', 'IMG_FOLDER_PREFIX', { folder }); else add('info', 'IMG_TEMPLATE', { template: t.description }); if (t && t.images.some(i => i.name === folder)) add('warn', 'IMG_EXISTS', { folder }); }
    if (!templates) add('warn', 'IMG_NO_SERVER');
    for (const f of files) { if (/\.(vmdk|vhdx?|vdi|ova|img)$/i.test(f) && f !== 'kernel.img') add('error', 'IMG_CONVERT', { file: f }); else if (!DISK.test(f)) add('error', 'IMG_DISK_NAME', { file: f }); }
    if (files.length && !files.some(f => /a\.qcow2$/.test(f))) add('error', 'IMG_FIRST_DISK');
    if (new Set(files).size !== files.length) add('error', 'IMG_DUPLICATE');
    if (!issues.some(i => i.level === 'error')) { const d = '/opt/unetlab/addons/qemu/' + folder; cmds.push(`mkdir -p ${q(d)}`, ...files.map(f => `# copy your file here: ${d}/${f}`), `/opt/qemu/bin/qemu-img info ${q(`${d}/${files.find(f => /\.qcow2$/.test(f))}`)}`, FIX); }
  } else if (kind === 'iol') {
    for (const f of files) if (!/^[A-Za-z0-9._-]+\.bin$/.test(f)) add('error', 'IMG_IOL_NAME', { file: f });
    add('warn', 'IMG_IOL_LICENSE'); if (!issues.some(i => i.level === 'error')) cmds.push(...files.map(f => `# copy your file here: /opt/unetlab/addons/iol/bin/${f}`), '# iourc: your own licence file, in /opt/unetlab/addons/iol/bin/', FIX);
  } else {
    for (const f of files) if (!/^(c1710|c3725|c7200)[A-Za-z0-9._-]*\.image$/.test(f)) add('error', 'IMG_DYN_NAME', { file: f });
    if (!issues.some(i => i.level === 'error')) cmds.push(...files.map(f => `# copy your unpacked image here: /opt/unetlab/addons/dynamips/${f}`), FIX);
  }
  return { ok: !issues.some(i => i.level === 'error'), issues, commands: cmds };
}
