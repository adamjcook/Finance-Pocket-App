import type { Account, AccountKind, SyncedState } from '../../model/types';
import { photoFor } from '../../model/repo';
import { Icon, type IconName } from './Icon';

const KIND_ICONS: Record<AccountKind, IconName> = {
  credit_card: 'accounts',
  loan: 'loan',
  savings: 'savings',
  investment: 'investment',
  checking: 'bank',
  other: 'wallet',
  pension: 'pension',
  junior_isa: 'sprout',
};

/** The round picture beside a name: the photo, or the account type's icon. Decorative, as the name is next to it. */
export function AvatarImage({ photo, kind, size }: { photo: string | null; kind: AccountKind; size: number }) {
  return (
    <span class="avatar" style={`width:${size}px;height:${size}px`} aria-hidden="true">
      {photo ? <img src={photo} alt="" draggable={false} /> : <Icon name={KIND_ICONS[kind]} size={Math.round(size * 0.54)} />}
    </span>
  );
}

export function Avatar({ state, account, size = 40 }: { state: SyncedState; account: Account; size?: number }) {
  return <AvatarImage photo={photoFor(state, account.id)} kind={account.kind} size={size} />;
}
