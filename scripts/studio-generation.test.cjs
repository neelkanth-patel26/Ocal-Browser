'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { generateStudioImage } = require('../studio-generation.cjs');

const options = { prompt: 'A mountain lake', quality: 'high', ratio: '16:9' };
const keys = { aiApiKey: 'gemini-test', openaiApiKey: 'openai-test' };
const reference = 'data:image/png;base64,YWJj';
const request = (fields, send) => generateStudioImage({ ...options, ...fields }, keys, new AbortController().signal, send);

test('Gemini sends the reference, shape and resolution and finds image parts', async () => {
    const url = await request({ provider: 'gemini', reference }, async (url, { body, headers }) => {
        assert.equal(headers['x-goog-api-key'], keys.aiApiKey);
        const data = JSON.parse(body);
        assert.deepEqual(data.generationConfig.imageConfig, { aspectRatio: '16:9', imageSize: '2K' });
        const parts = data.contents[0].parts;
        assert.equal(parts[0].inlineData.data, 'YWJj');
        assert.equal(parts[1].text, options.prompt);
        return Response.json({ candidates: [{ content: { parts: [{ text: 'done' }, parts[0]] } }] });
    });
    assert.equal(url, reference);
});

test('OpenAI generates from text or edits using multipart image data', async () => {
    for (const photo of [null, reference]) {
        const url = await request({ provider: 'openai', reference: photo }, async (endpoint, {body}) => {
            assert(endpoint.endsWith(photo ? '/edits' : '/generations'));
            const data = photo ? Object.fromEntries(body) : JSON.parse(body);
            assert.equal(data.size, '1536x864');
            assert.equal(data.quality, 'high');
            if (photo) assert.equal(await data['image[]'].text(), 'abc');
            return Response.json({data:[{b64_json:'YWJj'}]});
        });
        assert.equal(url, reference);
    }
});

test('FLUX sends the selected seed and rejects reference photos before upload', async () => {
    const fields = {provider:'flux', fluxKey:'flux-test', seed:42};
    const result = await request(fields, async (url, {headers}) => {
        assert.equal(new URL(url).searchParams.get('seed'), '42');
        assert.equal(headers.Authorization, 'Bearer flux-test');
        return new Response('abc', {headers:{'Content-Type':'image/png'}});
    });
    assert.equal(result, reference);
    await assert.rejects(request({...fields, reference}, assert.fail), /reference/);
});

test('provider failures are surfaced without retrying elsewhere', async () => {
    let calls = 0;
    await assert.rejects(request({provider:'openai'}, async () => {
        calls++;
        return new Response(null,{ status:429 });
    }), /quota/);
    assert.equal(calls, 1);
    await assert.rejects(request({provider:'gemini'}, async () => Response.json({})), /No image/);
});
