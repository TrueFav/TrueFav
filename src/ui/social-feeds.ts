import {
  feeds,
  validateSource,
  type FeedItem,
  type FeedSource,
  type FeedSite,
  type FeedKind,
} from '../integrations/social-feed';
import { takeoutVideos } from '../integrations/youtube/feed-takeout';
import { saveFeedItems, saveTakeoutLinks } from '../lib/feed-cards';
import { feedPreferences, saveFeedPreferences } from '../lib/feed-preferences';
import { endSession, firstSession, readFeed, type FeedDevice, type Session } from '../lib/feed-session';
import { followFeed, pollFeeds, subscriptions, unfollowFeed } from '../lib/feed-watch';
import { socialInfo, type CaptureService } from '../lib/social';
import { normalizeTags } from '../lib/validation';
import { feedText as t } from './social-feed-messages';
import './social-feeds.css';

export const socialFeedsTitle = () => t('title');
export function revealSocialFeeds() {
  const section = document.querySelector<HTMLDetailsElement>('#settings-panel details.social-feeds');
  if (!section) return;
  section.open = true;
  section.querySelector('summary')?.focus();
}
function el<K extends keyof HTMLElementTagNameMap>(tag: K, text = '', cls = '') {
  const node = document.createElement(tag);
  node.className = cls;
  if (text) node.textContent = text;
  return node;
}
function link(href: string, text: string) {
  const node = el('a', text);
  node.href = href;
  node.rel = 'noopener noreferrer';
  node.target = '_blank';
  return node;
}
function field(text: string, input: HTMLElement) {
  const label = el('label', text);
  label.append(input);
  return label;
}
function input(type = 'text') {
  const node = el('input');
  node.type = type;
  node.autocomplete = 'off';
  node.spellcheck = false;
  node.autocapitalize = 'none';
  return node;
}
function checkbox(box: HTMLInputElement, text: string) {
  const label = el('label', '', 'feed-row');
  label.append(box, el('span', text));
  return label;
}
function select(values: readonly string[], name: (value: string) => string) {
  const node = el('select');
  for (const value of values) {
    const option = el('option', name(value));
    option.value = value;
    node.append(option);
  }
  return node;
}
function button(label: string, action: () => void, primary = false) {
  const node = el('button', label, primary ? 'feed-primary' : '');
  node.type = 'button';
  node.onclick = action;
  return node;
}
function kindName(site: FeedSite, kind: FeedKind) {
  if (site === 'misskey') return t(kind === 'likes' ? 'reactions' : 'favourites');
  if (site === 'mastodon' && kind === 'likes') return t('favourites');
  return t(kind);
}

type Task = (action: () => Promise<void>, failure?: string) => void;
function optionsPanel(mobile: boolean, task: Task, resolver?: FeedDevice['shortLinks']) {
  const section = el('details');
  section.append(el('summary', t(resolver ? 'shareOptions' : 'options')));
  const fields = el('div', '', 'feed-fields');
  const sites = mobile ? Object.keys(socialInfo) : feeds.map((f) => f.site);
  const site = select(sites, (id) => socialInfo[id as CaptureService].name);
  const tags = input(),
    lookup = input('checkbox');
  function load() {
    tags.disabled = true;
    void feedPreferences()
      .then((settings) => {
        tags.value = (settings.tags[site.value as CaptureService] ?? []).join(', ');
        lookup.checked = settings.lookup;
        tags.disabled = false;
      })
      .catch(() => {});
  }
  site.onchange = load;
  load();
  fields.append(field(t('site'), site), field(t('tags'), tags));
  if (mobile) fields.append(checkbox(lookup, t('lookup')), el('p', t('mobile')));
  fields.append(
    button(t('apply'), () =>
      task(async () => {
        if (tags.disabled) return;
        const settings = await feedPreferences();
        settings.tags[site.value as CaptureService] = normalizeTags(tags.value.split(/[,、，]/));
        if (mobile) settings.lookup = lookup.checked;
        await saveFeedPreferences(settings);
        load();
      }),
    ),
  );
  section.append(fields);
  if (resolver) {
    const name = socialInfo[resolver.service].name;
    section.append(el('p', t('shortLinkNotice').replace('{site}', name), 'short-link-notice'));
  }
  return section;
}

export function socialFeedsPanel(device: FeedDevice, refresh: () => Promise<unknown>, mobile = false) {
  const root = el(mobile ? 'section' : 'details', '', 'social-feeds');
  if (!mobile) root.append(el('summary', socialFeedsTitle()));
  const fields = el('fieldset', '', 'feed-fields');
  const notice = el('div');
  notice.setAttribute('role', 'status');
  const watches = el('div', '', 'feed-fields');
  const form = el('div', '', 'feed-fields');
  const preview = el('div', '', 'feed-fields');
  const site = select(
    feeds.map((f) => f.site),
    (id) => socialInfo[id as FeedSite].name,
  );
  const active = () => root.isConnected && (mobile || (root as HTMLDetailsElement).open);
  const task: Task = (action, failure = t('fail')) => {
    if (fields.disabled) return;
    fields.disabled = true;
    notice.textContent = t('busy');
    void action()
      .then(() => {
        if (notice.textContent === t('busy')) notice.textContent = t('done');
      })
      .catch(() => {
        notice.textContent = failure;
      })
      .finally(() => {
        fields.disabled = false;
      });
  };

  async function list() {
    const saved = await subscriptions();
    watches.replaceChildren();
    for (const { source, key, checkedAt, added, problem } of saved) {
      const card = el('div', '', 'feed-watch');
      const actions = el('div', '', 'feed-options');
      actions.append(
        button(t('check'), () =>
          task(async () => {
            if (await pollFeeds(device, key)) await refresh();
            await list();
          }),
        ),
        button(t('remove'), () =>
          task(async () => {
            await unfollowFeed(device, key);
            await list();
          }),
        ),
      );
      card.append(
        el('strong', socialInfo[source.site].name + ' · ' + kindName(source.site, source.kind)),
        el('p', source.origin + ' · ' + new Date(checkedAt).toLocaleString()),
        el('p', problem ? t(problem === 'gap' ? 'gap' : 'fail') : t('added') + ' ' + added),
        actions,
      );
      watches.append(card);
    }
    if (saved.length) watches.append(el('p', t('revoke')));
  }

  // プレビューの認証情報は画面を離れると破棄。自動保存を選んだときだけ端末へ移す。
  let session: Session | undefined;
  let version = 0;
  function clear() {
    version++;
    if (session) void endSession(device, session);
    session = undefined;
    form.querySelectorAll<HTMLInputElement>('input[type=password]').forEach((node) => (node.value = ''));
    preview.replaceChildren();
    form.hidden = false;
    notice.textContent = '';
  }
  const teardown = new MutationObserver(() => {
    if (!root.isConnected) {
      teardown.disconnect();
      window.removeEventListener('pagehide', clear);
      clear();
    }
  });
  teardown.observe(document.body, { childList: true, subtree: true });
  root.addEventListener('toggle', () => {
    if (!active()) clear();
  });
  window.addEventListener('pagehide', clear);

  function show(source: FeedSource, first: { items: FeedItem[]; cursor?: string }, csv = false) {
    const current = version;
    const valid = () => active() && version === current;
    const temporary = source.site === 'youtube' && !csv;
    const choices = new Map<string, { item: FeedItem; box: HTMLInputElement }>();
    const results = el('div', '', 'feed-results');
    const selected = () =>
      Array.from(choices.values())
        .filter((c) => c.box.checked)
        .map((c) => c.item);
    const save = button(
      t('save'),
      () =>
        task(async () => {
          const { tags } = await feedPreferences();
          const selectedTags = tags[source.site] ?? [];
          const count = csv
            ? await saveTakeoutLinks(selected(), selectedTags, valid)
            : await saveFeedItems(source, selected(), selectedTags, valid);
          notice.textContent = t('added') + ' ' + count;
          if (count) await refresh();
          setAll(false);
        }),
      true,
    );
    function update() {
      const count = selected().length;
      save.disabled = !count;
      save.textContent = t('save') + ' (' + count + ')';
    }
    function setAll(value: boolean) {
      for (const { box } of choices.values()) box.checked = value;
      update();
    }
    const actions = el('div', '', 'feed-options');
    actions.append(
      button(t('all'), () => setAll(true)),
      button(t('none'), () => setAll(false)),
      save,
    );
    const more = button(t('more'), () =>
      task(async () => {
        if (!session || !cursor) return;
        const page = await readFeed(device, source, session, cursor);
        if (valid()) append(page);
      }),
    );
    let cursor: string | undefined;
    const visited = new Set<string>();
    function append(page: typeof first) {
      if (page.cursor && visited.has(page.cursor)) throw Error('Repeated cursor');
      cursor = page.cursor;
      if (cursor) visited.add(cursor);
      for (const item of page.items) {
        if (choices.has(item.id)) continue;
        const box = input('checkbox');
        choices.set(item.id, { item, box });
        const title = [item.author, item.title || item.text || item.url]
          .filter(Boolean)
          .join(' · ')
          .slice(0, 250);
        box.onchange = update;
        results.append(temporary ? link(item.url, title) : checkbox(box, title));
      }
      more.hidden = !cursor || choices.size >= 2000;
      actions.hidden = temporary || !choices.size;
      notice.textContent = choices.size ? '' : t('empty');
      update();
    }
    form.hidden = true;
    const heading = csv
      ? 'YouTube · CSV'
      : socialInfo[source.site].name + ' · ' + kindName(source.site, source.kind);
    preview.append(el('strong', heading), el('p', temporary ? t('yt') : t('intro')), results, more, actions);
    append(first);
    if (session && !temporary && first.items.length) {
      const enable = input('checkbox');
      const follow = button(t('device'), () =>
        task(async () => {
          if (!session || !enable.checked || !valid()) return;
          const saved = session;
          session = undefined;
          try {
            await followFeed(device, source, saved, first.items);
          } catch (error) {
            if (valid()) session = saved;
            else await endSession(device, saved);
            throw error;
          }
          clear();
          await list();
          notice.textContent = t('done');
        }),
      );
      follow.disabled = true;
      enable.onchange = () => {
        follow.disabled = !enable.checked;
      };
      preview.append(
        el('p', device.periodic ? t('background') : t('foreground')),
        checkbox(enable, t('consent')),
        follow,
      );
    }
    preview.append(button(t('reset'), clear));
  }

  function setup() {
    clear();
    const plugin = feeds.find((f) => f.site === site.value)!;
    const id = plugin.site;
    const kind = select(plugin.kinds, (k) => kindName(id, k as FeedKind));
    const origin = input('url'),
      account = input(),
      secret = input('password'),
      playlist = input();
    origin.value = plugin.defaultOrigin;
    origin.oninput = () => {
      secret.value = '';
    };
    const playlistField = field(t('playlist') + ' ID', playlist);
    const scope = el('p');
    function selectKind() {
      playlistField.hidden = kind.value !== 'playlist';
      const likes = kind.value === 'likes';
      scope.textContent =
        id === 'mastodon'
          ? likes
            ? 'read:favourites'
            : 'read:bookmarks'
          : id === 'misskey'
            ? likes
              ? 'read:account'
              : 'read:favorites'
            : 'youtube.readonly';
    }
    kind.onchange = selectKind;
    selectKind();
    form.replaceChildren(field(t('site'), site), field(t('kind'), kind), playlistField);
    if (id === 'youtube') {
      const csv = input('file');
      csv.accept = '.csv,text/csv';
      csv.onchange = () => {
        const file = csv.files?.[0];
        csv.value = '';
        if (!file) return;
        task(async () => {
          const current = version;
          if (file.size > 1000000) throw Error('CSV too large');
          const items = takeoutVideos(await file.text());
          if (active() && current === version)
            show({ site: id, kind: 'likes', origin: plugin.defaultOrigin }, { items }, true);
        }, t('invalid'));
      };
      const help = el('details');
      help.append(
        el('summary', t('googleAccess')),
        el('p', t('googleNotice')),
        link('https://myaccount.google.com/connections', t('googleAccess')),
        link('https://www.youtube.com/t/terms', t('youtubeTerms')),
        link('https://policies.google.com/privacy', t('googlePrivacy')),
      );
      form.append(el('p', t('yt')), field(t('csv'), csv), help);
    }
    if (id === 'bluesky') {
      account.placeholder = 'example.bsky.social';
      form.append(
        field(t('account'), account),
        link('https://bsky.app/settings/app-passwords', t('appLink')),
        el('p', t('bluesky')),
        field(t('password'), secret),
      );
    } else {
      if (id !== 'youtube')
        form.append(field(t('origin'), origin), el('p', t('trust')), el('p', t('accessHelp')));
      form.append(scope);
      if (id !== 'youtube' || !device.youtube) form.append(field(t('token'), secret));
    }
    if (id !== 'youtube') form.append(el('p', t('coverage')));
    form.append(
      el('p', t('connect')),
      button(
        t('preview'),
        () =>
          task(async () => {
            const current = version;
            const source = validateSource({
              site: id,
              kind: kind.value as FeedKind,
              origin: origin.value,
              playlist: playlist.value,
            });
            const opening = firstSession(device, source, account.value, secret.value);
            secret.value = '';
            const auth = await opening;
            if (!active() || current !== version) {
              await endSession(device, auth);
              return;
            }
            session = auth;
            try {
              const first = await readFeed(device, source, auth);
              if (active() && current === version) show(source, first);
            } catch (error) {
              if (current === version) clear();
              throw error;
            }
          }),
        true,
      ),
    );
  }
  site.onchange = setup;
  fields.append(watches, optionsPanel(mobile, task, mobile ? device.shortLinks : undefined), form, preview);
  root.append(fields, notice);
  setup();
  void list().catch(() => {
    notice.textContent = t('fail');
  });
  return root;
}
