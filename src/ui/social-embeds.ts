import { planEmbed } from '../integrations/embeds';
import { identifyYoutubePlayer } from '../integrations/youtube/extension-embed';
import { inlineEmbed } from './inline-embed';
import { officialFrame } from './embed-frame';
import { detailPreference } from '../lib/embed-preference';
import type { Favorite } from '../lib/types';
import { button } from './elements';
import { openEmbedDisplay } from './embed-display';
import { embedLabel } from './embed-text';
import { appendShortEmbed } from './short-embed';
import type { ShortService } from '../integrations/embeds/short-embed';
import {
  allowAutomaticShortLinks,
  extensionShortRedirect,
  watchShortPermissions,
} from './short-embed-extension';
import { presentationFor } from '../integrations/presentation';
import { dialog } from './dialogs';

export function appendEmbed(
  parent: HTMLElement,
  card: Favorite,
  detail = false,
  shortService?: ShortService,
) {
  const surface = location.protocol === 'chrome-extension:' ? 'extension' : 'web';
  if (surface === 'web' && !/^https?:$/.test(location.protocol)) return;
  const plan = planEmbed(card, 'browser');
  if (plan.kind === 'short') {
    appendShortEmbed(
      parent,
      card,
      plan.source,
      (slot, preview, service) => appendEmbed(slot, preview, detail, service),
      surface === 'extension' ? extensionShortRedirect : undefined,
      surface === 'extension' ? allowAutomaticShortLinks : undefined,
      surface === 'extension' ? watchShortPermissions : undefined,
    );
    return;
  }
  if (plan.kind !== 'inline') return;
  const { target } = plan;
  if (plan.openInCard) {
    parent.append(inlineEmbed(target, surface, card, { shortService }));
    return;
  }
  const preference = detailPreference(target);
  const needsIdentity = surface === 'extension' && target.network === 'youtube';
  const site = card.kind === 'bookmark' ? presentationFor(card.url)?.card?.(card) : undefined;
  const open = button(
    embedLabel(target),
    'button secondary embed-open',
    () =>
      openEmbedDisplay(
        target,
        surface,
        async (ready) => {
          if (needsIdentity && !(await identifyYoutubePlayer(true))) return false;
          return officialFrame(ready, surface);
        },
        open,
        preference,
      ),
    target.video ? 'play' : 'image',
  );
  parent.append(
    inlineEmbed(target, surface, card, {
      detail,
      shortService,
      manual: site?.afterTitle?.({ demo: false, dialog }) ?? open,
      authorize: needsIdentity ? identifyYoutubePlayer : undefined,
    }),
  );
}
