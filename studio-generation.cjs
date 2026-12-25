'use strict';

const sizes = {
    '1:1': '1024x1024', '16:9': '1536x864', '9:16': '864x1536',
    '4:3': '1152x864', '3:4': '864x1152'
};

async function generateStudioImage(request, settings, signal, send = globalThis.fetch) {
    const { provider, ratio, quality, reference, seed } = request;
    const prompt = request.prompt?.trim();
    if (!prompt || !Object.hasOwn(sizes, ratio)) throw new Error('Enter a prompt and select an aspect ratio.');
    const high = quality === 'high';
    const size = sizes[ratio];
    const key = ({
        gemini: settings.aiApiKey || process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY,
        openai: settings.openaiApiKey || process.env.OPENAI_API_KEY,
        flux: request.fluxKey || process.env.POLLINATIONS_API_KEY
    })[provider]?.trim();
    if (!key) throw new Error(provider === 'flux' ? 'Enter a Pollinations key under Options to use FLUX.'
        : 'Add a key for this provider in Settings → AI or choose another model.');

    let photo;
    if (reference) {
        const match = /^data:(image\/(?:jpeg|png|webp));base64,/.exec(reference);
        if (!match || reference.length > 14500000) throw new Error('Use a PNG, JPEG or WebP image under 10 MB.');
        photo = { mimeType: match[1], data: reference.slice(match[0].length) };
    }
    async function call(url, options) {
        const response = await send(url, { ...options, signal, redirect: 'error' });
        if (response.ok) return response;
        const message = {
            401: 'Check your API key.', 403: 'Check model access and billing.',
            402: 'Check the provider credit balance.', 429: 'Check your quota or retry in a minute.',
            413: 'Use a smaller reference image.'
        }[response.status] || 'Check the prompt, reference and model availability.';
        throw new Error(`Image request failed (${response.status}). ${message}`);
    }

    let data, mime = 'image/png';
    if (provider === 'gemini') {
        const parts = photo ? [{ inlineData: photo }, { text: prompt }] : [{ text: prompt }];
        const res = await call('https://generativelanguage.googleapis.com/v1beta/models/gemini-3.1-flash-image:generateContent', {
            method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
            body: JSON.stringify({
                contents: [{ role: 'user', parts }],
                generationConfig: { responseModalities: ['IMAGE'], imageConfig: { aspectRatio: ratio, imageSize: high ? '2K' : '1K' } }
            })
        });
        const result = await res.json();
        const image = result.candidates?.[0]?.content?.parts?.find(part => part.inlineData?.data)?.inlineData;
        data = image?.data;
        mime = image?.mimeType || mime;
    } else if (provider === 'openai') {
        const fields = { model: 'gpt-image-2', prompt, size, quality: high ? 'high' : 'medium' };
        const headers = { Authorization: 'Bearer ' + key };
        let body;
        if (photo) {
            body = new FormData();
            for (const [name, value] of Object.entries(fields)) body.append(name, value);
            body.append('image[]', new Blob([Buffer.from(photo.data, 'base64')], { type: photo.mimeType }), 'reference.' + photo.mimeType.split('/')[1]);
        } else {
            headers['Content-Type'] = 'application/json';
            body = JSON.stringify(fields);
        }
        const endpoint = photo ? 'edits' : 'generations';
        const res = await call('https://api.openai.com/v1/images/' + endpoint, { method: 'POST', headers, body });
        data = (await res.json()).data?.[0]?.b64_json;
    } else if (provider === 'flux') {
        if (photo) throw new Error('Select Gemini or OpenAI to edit a reference image.');
        const [width, height] = size.split('x');
        const params = new URLSearchParams({ model: 'black-forest-labs/flux.1-schnell', width, height, seed, private: 'true' });
        const res = await call(`https://gen.pollinations.ai/image/${encodeURIComponent(prompt)}?${params}`,
            { headers: { Authorization: 'Bearer ' + key } });
        mime = res.headers.get('content-type')?.split(';')[0];
        data = Buffer.from(await res.arrayBuffer()).toString('base64');
    }
    if (!data || !/^image\/(png|jpeg|webp)$/.test(mime)) throw new Error('No image returned. Try a different prompt or reference.');
    return `data:${mime};base64,${data}`;
}

module.exports = { generateStudioImage };
