import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import '@helpers/peerIdPolyfill';
import {AppUsersManager} from '@appManagers/appUsersManager';
import {InternalLinkProcessor} from '@lib/internalLinkProcessor';
import {INTERNAL_LINK_TYPE} from '@lib/internalLink';
import wrapUrl from '@lib/richTextProcessor/wrapUrl';
import wrapTelegramUrlToAnchor from '@lib/richTextProcessor/wrapTelegramUrlToAnchor';
import getWebPageActionOnClick from '@components/chat/getWebPageActionOnClick';
import type {User, WebPage} from '@layer';

const fixtures = vi.hoisted(() => ({
  appImManager: {chat: {peerId: 0}, setInnerPeer: vi.fn()},
  sidebar: {toggleSidebar: vi.fn()},
  rootScope: {myId: 1},
  toast: vi.fn(),
  createContact: vi.fn(),
  mirror: vi.fn()
}));

// Keep the actual processor, URL parsing, registered anchor callbacks and user
// cache. The rest of the app's popup graph is outside this link's execution path.
vi.mock('@lib/appImManager', () => ({default: fixtures.appImManager, APP_TABS: {}}));
vi.mock('@lib/rootScope', () => ({default: fixtures.rootScope}));
vi.mock('@components/sidebarRight', () => ({default: fixtures.sidebar}));
vi.mock('@components/toast', () => ({toastNew: fixtures.toast, hideToast: vi.fn()}));
vi.mock('@components/popups/createContact', () => ({default: fixtures.createContact}));
vi.mock('@lib/mainWorker/mainMessagePort', () => ({
  default: {getInstance: () => ({invokeVoid: fixtures.mirror})}
}));
vi.mock('@lib/langPack', () => ({i18n: vi.fn(), _i18n: vi.fn()}));
vi.mock('@environment/groupCallSupport', () => ({default: false}));
vi.mock('@stores/stars', () => ({prefetchStars: vi.fn()}));
vi.mock('@lib/solidjs/hotReloadGuardProvider', () => ({default: vi.fn()}));
vi.mock('@components/popups/sharedFolderInvite', () => ({default: vi.fn()}));
vi.mock('@components/popups/joinChatInvite', () => ({default: vi.fn()}));
vi.mock('@components/popups/payment', () => ({createPaymentPopup: vi.fn()}));
vi.mock('@components/popups/peer', () => ({default: vi.fn()}));
vi.mock('@components/popups/pickUser', () => ({showPickUser3Popup: vi.fn(), showSharingPicker2Popup: vi.fn()}));
vi.mock('@components/popups/stickers', () => ({default: vi.fn()}));
vi.mock('@components/stories/viewer', () => ({createStoriesViewerWithPeer: vi.fn()}));
vi.mock('@components/popups/premium', () => ({default: vi.fn()}));
vi.mock('@components/popups/boost', () => ({default: vi.fn()}));
vi.mock('@components/popups/giftLink', () => ({default: vi.fn()}));
vi.mock('@components/popups/stars', () => ({default: vi.fn(), showGiftStarsPicker: vi.fn()}));
vi.mock('@components/popups/sendGift', () => ({default: vi.fn()}));
vi.mock('@components/popups/sendGiftPicker', () => ({default: vi.fn()}));
vi.mock('@components/popups/starGiftInfo', () => ({default: vi.fn()}));
vi.mock('@components/browser', () => ({openInstantViewInAppBrowser: vi.fn()}));
vi.mock('@components/sidebarLeft', () => ({default: vi.fn()}));
vi.mock('@components/solidJsTabs/tabs', () => ({AppContactsTab: vi.fn(), AppNewChannelTab: vi.fn(), AppMyStoriesTab: vi.fn()}));
vi.mock('@components/sidebarLeft/tabs/createNewGroupTab', () => ({default: vi.fn()}));
vi.mock('@components/solidJsTabs', () => ({AppEditProfileTab: vi.fn(), AppSettingsTab: vi.fn(), getEditProfileInitArgs: vi.fn()}));
vi.mock('@components/popups/birthday', () => ({default: vi.fn(), saveMyBirthday: vi.fn()}));
vi.mock('@components/popups/addBotToChat', () => ({default: vi.fn()}));

const TOKEN = 'opaque-profile_token';
const USER_ID = 42 as UserId;

function makeUser(id: UserId = USER_ID, firstName = 'Profile'): User.user {
  return {_: 'user', pFlags: {}, id, access_hash: '100', first_name: firstName};
}

function makeUsersManager() {
  const manager = new AppUsersManager();
  const response = vi.fn(async() => makeUser());
  const invokeApiSingleProcess = vi.fn(({processResult}) => response().then(processResult));
  Object.assign(manager, {
    users: {},
    usernames: {},
    contactsList: new Set(),
    apiManager: {invokeApiSingleProcess},
    rootScope: {dispatchEvent: vi.fn()},
    peersStorage: {isPeerNeeded: () => false},
    appStoriesManager: {saveApiPeerStories: vi.fn()}
  });
  return {manager, response, invokeApiSingleProcess};
}

function deferred<T>() {
  let resolve: (value: T) => void;
  const promise = new Promise<T>((r) => resolve = r);
  return {promise, resolve};
}

// Both decoded QR/input URLs and appImManager.openUrl dispatch the handler
// returned by wrapUrl with an anchor. Use the registered handler, not a copy of
// its parsing or import logic.
function dispatchUrl(url: string) {
  const wrapped = wrapUrl(url);
  expect(wrapped.onclick).toBeDefined();
  const anchor = document.createElement('a');
  anchor.href = wrapped.url;
  return (window as any)[wrapped.onclick](anchor);
}

describe('temporary profile links', () => {
  let processor: InternalLinkProcessor;
  let users: ReturnType<typeof makeUsersManager>;
  let openWindow: ReturnType<typeof vi.spyOn>;
  let setStorageItem: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    vi.clearAllMocks();
    fixtures.rootScope.myId = 1;
    fixtures.appImManager.chat.peerId = 0;
    fixtures.appImManager.setInnerPeer.mockImplementation(async({peerId}) => {
      fixtures.appImManager.chat.peerId = peerId;
    });
    users = makeUsersManager();
    processor = new InternalLinkProcessor();
    processor.construct({appUsersManager: users.manager} as any);
    openWindow = vi.spyOn(window, 'open').mockImplementation(() => null);
    setStorageItem = vi.spyOn(Storage.prototype, 'setItem');
  });

  afterEach(() => {
    openWindow.mockRestore();
    setStorageItem.mockRestore();
    document.body.textContent = '';
  });

  it.each([
    `https://safelink.chat/contact/${TOKEN}`,
    `https://www.safelink.chat/contact/${TOKEN}#ignored`,
    `tg://contact?token=${TOKEN}`,
    `safelink://contact?token=${TOKEN}`,
    `tg:contact?token=${TOKEN}`,
    `https://t.me/contact/${TOKEN}`
  ])('imports and opens the native profile for %s', async(url) => {
    await dispatchUrl(url);

    expect(users.invokeApiSingleProcess).toHaveBeenCalledWith(expect.objectContaining({
      method: 'contacts.importContactToken', params: {token: TOKEN}
    }));
    expect(users.manager.getUser(USER_ID)?.first_name).toBe('Profile');
    expect(fixtures.mirror).toHaveBeenCalledWith('mirror', expect.objectContaining({
      name: 'peers', key: '' + USER_ID
    }));
    expect(fixtures.appImManager.setInnerPeer).toHaveBeenCalledExactlyOnceWith({peerId: USER_ID.toPeerId(false)});
    expect(fixtures.sidebar.toggleSidebar).toHaveBeenCalledExactlyOnceWith(true, true);
    expect(users.manager.isContact(USER_ID)).toBe(false);
    expect(fixtures.createContact).not.toHaveBeenCalled();
    expect(openWindow).not.toHaveBeenCalled();
    expect(setStorageItem).not.toHaveBeenCalled();
  });

  it.each([
    {_: 'userEmpty', id: USER_ID},
    {_: 'user', pFlags: {deleted: true}, id: USER_ID}
  ])('rejects a non-viewable user returned by the API', async(user) => {
    users.response.mockResolvedValue(user as User.user);
    await dispatchUrl(`tg://contact?token=${TOKEN}`);
    expect(fixtures.toast).toHaveBeenCalledExactlyOnceWith({langPackKey: 'Link.Invalid'});
    expect(fixtures.appImManager.setInnerPeer).not.toHaveBeenCalled();
    expect(fixtures.sidebar.toggleSidebar).not.toHaveBeenCalled();
  });

  it('updates the existing canonical user before returning it', async() => {
    const existing = makeUser(USER_ID, 'Old');
    users.manager.saveApiUser(existing);
    const imported = await users.manager.importContactToken(TOKEN);

    expect(imported).toBe(existing);
    expect(users.manager.getUser(USER_ID)).toBe(existing);
    expect(existing.first_name).toBe('Profile');
  });

  it('uses the registered handler on a rendered message anchor', async() => {
    const anchor = wrapTelegramUrlToAnchor(`https://safelink.chat/contact/${TOKEN}`);
    expect(anchor.getAttribute('onclick')).toBe('contact(this)');
    expect(anchor.target).toBe('');
    await (window as any).contact(anchor);
    expect(fixtures.sidebar.toggleSidebar).toHaveBeenCalledWith(true, true);
  });

  it('routes a profile preview card through the same registered handler', async() => {
    const url = `https://safelink.chat/contact/${TOKEN}`;
    const webPage = {_: 'webPage', type: 'telegram_user', url} as WebPage;
    const onClick = getWebPageActionOnClick(webPage, ['telegram_user']);
    expect(onClick).toBeTypeOf('function');
    onClick(new Event('click', {cancelable: true}));
    await vi.waitFor(() => expect(fixtures.sidebar.toggleSidebar).toHaveBeenCalledWith(true, true));
    expect(users.manager.getUser(USER_ID)).toBeDefined();
    expect(openWindow).not.toHaveBeenCalled();
  });

  it('decodes each token once without imposing a server-specific length', async() => {
    await dispatchUrl('https://safelink.chat/contact/opaque%2F%2B%3D');
    expect(users.invokeApiSingleProcess).toHaveBeenCalledWith(expect.objectContaining({
      params: {token: 'opaque/+='}
    }));
  });

  it.each(['unknown', 'expired', 'deleted target'])('shows an in-app error for an %s token', async() => {
    users.response.mockRejectedValue({type: 'IMPORT_TOKEN_INVALID'});
    await dispatchUrl(`https://safelink.chat/contact/${TOKEN}`);
    expect(fixtures.toast).toHaveBeenCalledExactlyOnceWith({langPackKey: 'Link.Invalid'});
    expect(fixtures.appImManager.setInnerPeer).not.toHaveBeenCalled();
    expect(fixtures.sidebar.toggleSidebar).not.toHaveBeenCalled();
    expect(fixtures.createContact).not.toHaveBeenCalled();
    expect(openWindow).not.toHaveBeenCalled();
  });

  it('handles a failed request without logging or opening the token', async() => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    users.response.mockRejectedValue({type: 'INTERNAL_SERVER_ERROR'});
    await dispatchUrl(`safelink://contact?token=${TOKEN}`);
    expect(fixtures.toast).toHaveBeenCalledExactlyOnceWith({langPackKey: 'Error.AnError'});
    expect(log).not.toHaveBeenCalled();
    expect(openWindow).not.toHaveBeenCalled();
    log.mockRestore();
  });

  it.each([
    'https://safelink.chat/contact',
    'https://safelink.chat/contact/',
    'https://safelink.chat/contact/extra/path',
    'https://safelink.chat/contact/%E0%A4%A',
    'tg://contact',
    'safelink://contact?token='
  ])('keeps a malformed profile URL inside the app: %s', async(url) => {
    await dispatchUrl(url);
    expect(users.invokeApiSingleProcess).not.toHaveBeenCalled();
    expect(fixtures.toast).toHaveBeenCalledExactlyOnceWith({langPackKey: 'Link.Invalid'});
    expect(openWindow).not.toHaveBeenCalled();
  });

  it('does not open a profile after an account switch', async() => {
    const pending = deferred<User.user>();
    users.response.mockReturnValue(pending.promise);
    const processing = dispatchUrl(`tg://contact?token=${TOKEN}`);
    fixtures.rootScope.myId = 2;
    pending.resolve(makeUser());
    await processing;
    expect(fixtures.appImManager.setInnerPeer).not.toHaveBeenCalled();
    expect(fixtures.sidebar.toggleSidebar).not.toHaveBeenCalled();
    expect(fixtures.toast).not.toHaveBeenCalled();
  });

  it('does not show an old result after the managers are reconstructed', async() => {
    const pending = deferred<User.user>();
    users.response.mockReturnValue(pending.promise);
    const processing = dispatchUrl(`tg://contact?token=${TOKEN}`);
    processor.construct({appUsersManager: makeUsersManager().manager} as any);
    pending.resolve(makeUser());
    await processing;
    expect(fixtures.appImManager.setInnerPeer).not.toHaveBeenCalled();
  });

  it('keeps the most recent profile request when responses arrive out of order', async() => {
    const first = deferred<User.user>();
    users.response.mockReturnValueOnce(first.promise);
    const processing = dispatchUrl(`tg://contact?token=${TOKEN}`);
    await dispatchUrl('tg://contact?token=next');
    first.resolve(makeUser(43 as UserId));
    await processing;
    expect(fixtures.appImManager.setInnerPeer).toHaveBeenCalledTimes(1);
    expect(fixtures.appImManager.setInnerPeer).toHaveBeenCalledWith({peerId: USER_ID.toPeerId(false)});
  });

  it('does not open a sidebar after the peer navigation has been superseded', async() => {
    const navigation = deferred<void>();
    fixtures.appImManager.setInnerPeer.mockReturnValue(navigation.promise);
    const processing = dispatchUrl(`tg://contact?token=${TOKEN}`);
    await vi.waitFor(() => expect(fixtures.appImManager.setInnerPeer).toHaveBeenCalledTimes(1));
    fixtures.appImManager.chat.peerId = 99;
    navigation.resolve();
    await processing;
    expect(fixtures.sidebar.toggleSidebar).not.toHaveBeenCalled();
  });

  it('preserves group invites and the separate new-contact intent', async() => {
    const joinChat = vi.spyOn(processor, 'processJoinChatLink').mockResolvedValue(undefined);
    await dispatchUrl('https://safelink.chat/+invite-value');
    expect(joinChat).toHaveBeenCalledWith({_: INTERNAL_LINK_TYPE.JOIN_CHAT, invite: 'invite-value'});
    await dispatchUrl('tg://new/contact');
    expect(fixtures.createContact).toHaveBeenCalledExactlyOnceWith();
    expect(users.invokeApiSingleProcess).not.toHaveBeenCalled();
  });

  it.each([
    'https://safelink.chat.evil.test/contact/token',
    'https://safelink.chat@evil.test/contact/token',
    'https://evil.test/contact/token'
  ])('does not trust a lookalike profile URL: %s', (url) => {
    expect(wrapUrl(url).onclick).toBeUndefined();
    expect(users.invokeApiSingleProcess).not.toHaveBeenCalled();
  });
});
