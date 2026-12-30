const fs = require('fs');
const path = require('path');

// Windows shell icons use an ICO directory containing one image per DPI size.
function encodeIcon(image) {
    const sizes = [16, 20, 24, 32, 40, 48, 64, 96, 128, 256];
    const directory = Buffer.alloc(6 + sizes.length * 16);
    directory.writeUInt16LE(1, 2);
    directory.writeUInt16LE(sizes.length, 4);
    let offset = directory.length;
    const frames = sizes.map((width, index) => {
        const frame = image.resize({ width, height: width, quality: 'best' }).toPNG();
        const pos = 6 + index * 16;
        directory[pos] = directory[pos + 1] = width % 256;
        directory.writeUInt16LE(1, pos + 4);
        directory.writeUInt16LE(32, pos + 6);
        directory.writeUInt32LE(frame.length, pos + 8);
        directory.writeUInt32LE(offset, pos + 12);
        offset += frame.length;
        return frame;
    });
    return Buffer.concat([directory, ...frames]);
}

function updateShortcuts(app, shell, image) {
    const programs = path.join(app.getPath('appData'), 'Microsoft', 'Windows', 'Start Menu', 'Programs');
    const links = [];
    for (const dir of [programs, app.getPath('desktop')]) {
        const file = path.join(dir, 'Ocal Browser.lnk');
        if (!fs.existsSync(file)) continue;
        try {
            const link = shell.readShortcutLink(file);
            if (link.target.toLowerCase() === app.getPath('exe').toLowerCase()) links.push({ file, link });
        } catch {
            // Virtual desktop links inherit the Start menu shortcut icon.
        }
    }
    if (!links.length) return;
    // Alternate two filenames to refresh Explorer's cache without restarting it.
    const icons = [0, 1].map(i => path.join(app.getPath('userData'), 'ocal-theme-' + i + '.ico'));
    const bytes = encodeIcon(image);
    let icon = icons.find(file => fs.existsSync(file) && fs.readFileSync(file).equals(bytes));
    if (!icon) {
        icon = links[0].link.icon === icons[0] ? icons[1] : icons[0];
        fs.writeFileSync(icon, bytes);
    }
    for (const { file, link } of links) {
        if (link.icon !== icon && !shell.writeShortcutLink(file, 'update', { icon, iconIndex: 0 })) {
            console.warn('Could not update Ocal shortcut icon:', file);
        }
    }
}

module.exports = { encodeIcon, updateShortcuts };
