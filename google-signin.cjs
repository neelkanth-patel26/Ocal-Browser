const accountUrl = 'https://accounts.google.com/';

function createRejectionHandler({ app, dialog, clipboard, shell }) {
    const pending = new WeakSet();
    return async ({ sender, senderFrame }) => {
        if (sender.isDestroyed() || !senderFrame || senderFrame !== sender.mainFrame || pending.has(sender)) return;
        if (!senderFrame.url.startsWith(accountUrl)) return;
        pending.add(sender);
        try {
            const canOpen = !app.isDefaultProtocolClient('https');
            const buttons = ['Copy Google sign-in address', 'Cancel'];
            if (canOpen) buttons.unshift('Open in default browser');
            const { response } = await dialog.showMessageBox({
                type: 'info',
                title: 'Google sign-in',
                message: 'Google declined sign-in in Ocal',
                detail: 'Open https://accounts.google.com/ in Chrome, Edge, or Firefox to sign in. Your Google session will stay in that browser.',
                buttons,
                cancelId: buttons.length - 1,
                defaultId: buttons.length - 1
            });
            if (response === buttons.length - 2) clipboard.writeText(accountUrl);
            if (canOpen && response === 0) {
                try {
                    await shell.openExternal(accountUrl);
                } catch {
                    dialog.showErrorBox('Could not open the browser', 'Open https://accounts.google.com/ in Chrome, Edge, or Firefox.');
                }
            }
        } finally {
            pending.delete(sender);
        }
    };
}

module.exports = { createRejectionHandler };
