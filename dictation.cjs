'use strict';

const { execFile } = require('node:child_process');
const path = require('node:path');

// Audio arrives on stdin as 16 kHz mono signed PCM. Nothing is written to disk.
const recognize = String.raw`
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.Encoding]::UTF8
Add-Type -AssemblyName System.Speech
$engine = New-Object System.Speech.Recognition.SpeechRecognitionEngine
$stream = New-Object IO.MemoryStream
try {
    [Console]::OpenStandardInput().CopyTo($stream)
    $stream.Position = 0
    $format = [System.Speech.AudioFormat.SpeechAudioFormatInfo]::new(16000, 16, 1)
    $engine.SetInputToAudioStream($stream, $format)
    $engine.LoadGrammar([System.Speech.Recognition.DictationGrammar]::new())
    while ($stream.Position -lt $stream.Length -and $null -ne ($result = $engine.Recognize())) {
        [Console]::WriteLine($result.Text)
    }
} finally {
    $engine.Dispose()
    $stream.Dispose()
}`;

function recognizeWindows(pcm) {
    const shell = path.join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    return new Promise((resolve, reject) => {
        const child = execFile(shell, ['-NoProfile', '-NonInteractive', '-Command', recognize],
            { windowsHide: true, timeout: 45000 }, (err, stdout) => {
                if (err) reject(err);
                else resolve(stdout.trim().replace(/\r?\n/g, ' '));
            });
        child.stdin.on('error', reject);
        child.stdin.end(pcm);
    });
}

function wavFile(pcm) {
    const header = Buffer.alloc(44);
    header.write('RIFF');
    header.writeUInt32LE(36 + pcm.length, 4);
    header.write('WAVEfmt ', 8);
    header.writeUInt32LE(16, 16);
    header.writeUInt16LE(1, 20);
    header.writeUInt16LE(1, 22);
    header.writeUInt32LE(16000, 24);
    header.writeUInt32LE(32000, 28);
    header.writeUInt16LE(2, 32);
    header.writeUInt16LE(16, 34);
    header.write('data', 36);
    header.writeUInt32LE(pcm.length, 40);
    return Buffer.concat([header, pcm]);
}

async function recognizeCloud(pcm, engine, key) {
    const signal = AbortSignal.timeout(45000);
    const audio = wavFile(pcm);
    if (engine === 'gemini') {
        const res = await fetch('https://generativelanguage.googleapis.com/v1beta/models/gemini-flash-latest:generateContent', {
            method: 'POST', signal,
            headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
            body: JSON.stringify({ contents: [{ parts: [
                { inlineData: { mimeType: 'audio/wav', data: audio.toString('base64') } },
                { text: 'Transcribe the spoken words only. Return empty text for silence.' }
            ] }] })
        });
        if (!res.ok) throw new Error('Transcription failed');
        return (await res.json()).candidates?.[0]?.content?.parts?.[0]?.text;
    }
    const groq = engine === 'groq';
    const form = new FormData();
    form.append('file', new Blob([audio], { type: 'audio/wav' }), 'dictation.wav');
    form.append('model', groq ? 'whisper-large-v3-turbo' : 'whisper-1');
    const endpoint = groq ? 'https://api.groq.com/openai/v1' : 'https://api.openai.com/v1';
    const res = await fetch(endpoint + '/audio/transcriptions', {
        method: 'POST', signal, headers: { Authorization: 'Bearer ' + key }, body: form
    });
    if (!res.ok) throw new Error('Transcription failed');
    return (await res.json()).text;
}

async function transcribeDictation(samples, settings) {
    if (!(samples instanceof Int16Array) || samples.length < 3200 || samples.length > 16000 * 125) {
        return { error: 'Record between one second and two minutes.' };
    }
    const pcm = Buffer.from(samples.buffer, samples.byteOffset, samples.byteLength);
    const engine = settings.aiEngine || 'local';
    const key = {
        openai: settings.openaiApiKey || process.env.OPENAI_API_KEY,
        gemini: settings.aiApiKey || process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY,
        groq: settings.groqApiKey || process.env.GROQ_API_KEY
    }[engine]?.trim();
    try {
        let text;
        if (key) text = await recognizeCloud(pcm, engine, key);
        else if (process.platform === 'win32') text = await recognizeWindows(pcm);
        else return { error: 'Configure OpenAI or Gemini in AI settings to enable dictation.' };
        return text?.trim() ? { text: text.trim() } : { error: 'No speech detected. Move closer to the microphone and try again.' };
    } catch {
        return { error: key ? 'Transcription failed. Check the connection and AI provider settings.'
            : 'Windows speech recognition failed. Check the installed speech language or use Windows + H.' };
    }
}

module.exports = { transcribeDictation };
