import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {logger, LogTypes} from '@lib/logger';
import {clearLogBuffer, getLogEntries, setLogBufferEnabled} from '@lib/debug/logsBuffer';

const TOKEN = 'private-temporary-profile-token';
const URL = `https://safelink.chat/contact/${TOKEN}`;

describe('contact token logging', () => {
  beforeEach(() => {
    setLogBufferEnabled(true);
    clearLogBuffer();
  });

  afterEach(() => {
    clearLogBuffer();
    vi.restoreAllMocks();
  });

  it('redacts API params in console output and the exported log buffer', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const params = {token: TOKEN};
    const log = logger('CONTACT-TEST', LogTypes.Error, true);
    log.error('Error', 400, 'IMPORT_TOKEN_INVALID', 'contacts.importContactToken', params);

    expect(JSON.stringify(error.mock.calls)).not.toContain(TOKEN);
    expect(JSON.stringify(getLogEntries())).not.toContain(TOKEN);
    expect(params.token).toBe(TOKEN);
  });

  it('redacts a profile-token response inside MTProto containers', () => {
    const output = vi.spyOn(console, 'debug').mockImplementation(() => {});
    const exported = {_: 'exportedContactToken', url: URL, expires: 123};
    const message = {_: 'msg_container', messages: [{_: 'message', body: {_: 'rpc_result', result: exported}}]};
    const log = logger('CONTACT-TEST', LogTypes.Debug, true);
    log.debug('process message', message);

    expect(JSON.stringify(output.mock.calls)).not.toContain(TOKEN);
    expect(JSON.stringify(getLogEntries())).not.toContain(TOKEN);
    expect(exported.url).toBe(URL);
  });

  it('redacts request bodies when they are logged during send or retry', () => {
    const output = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const body = Array.from(new TextEncoder().encode(TOKEN));
    const message = {humanReadable: 'contacts.importContactToken', body};
    const log = logger('CONTACT-TEST', LogTypes.Warn, true);
    log.warn('push', message);

    expect(output.mock.calls[0][output.mock.calls[0].length - 1]).toEqual({...message, body: '[contact token redacted]'});
    expect(message.body).toBe(body);
  });

  it('preserves ordinary log arguments', () => {
    const output = vi.spyOn(console, 'log').mockImplementation(() => {});
    const params = {phone: '123', value: 'ordinary'};
    const log = logger('CONTACT-TEST', LogTypes.Log, true);
    log('call', 'contacts.resolvePhone', params);

    expect(output.mock.calls[0][output.mock.calls[0].length - 1]).toBe(params);
    expect(getLogEntries()[0].args).toEqual(['call', 'contacts.resolvePhone', params]);
  });
});
