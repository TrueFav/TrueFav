import { detailLabel } from '../lib/card-detail-labels';
import { iconButton } from './elements';

export function panelDetail(open: () => void) {
  const detail = iconButton(detailLabel.details(), 'file', open);
  detail.classList.add('panel-detail');
  return detail;
}
