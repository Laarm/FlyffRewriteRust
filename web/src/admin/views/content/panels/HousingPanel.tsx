// Content -> Housing & guild houses (Plan/25 section 7.3, 22 sections 12-13; WP-ADMIN-31): the guild houses (upkeep and its days left, expiry
// marks, furniture, the room layer) and the personal rooms that are LOADED in memory (only owners in the world have one; the panel says so).
// Read only: the plan lists no action. Each name links to the guild or character drawer.
import { Badge, Table, type Column } from '../../../components';
import type { GuildHouseDto, HousingRoomDto } from '../../../gen/dto';
import { CharacterLink, GuildLink, When } from './format';
import { PanelFrame } from './PanelFrame';
import { P } from './strings';

const H = P.housing;

/** The days of upkeep as text: `expired`, `0 d` for the last day. */
export function daysText(h: GuildHouseDto): string {
  return h.expired || h.days_left === null ? H.expired : `${String(h.days_left)} d`;
}

export function HousingPanel() {
  return (
    <PanelFrame id="housing" specs={() => []}>
      {(b) => {
        const houseCols: Column<GuildHouseDto>[] = [
          {
            id: 'guild',
            header: P.common.guild,
            cell: (h) => <GuildLink who={h.guild} />,
            text: (h) => h.guild.name,
          },
          {
            id: 'upkeep',
            header: H.upkeep,
            cell: (h) =>
              h.expired ? <Badge tone="danger">{H.expired}</Badge> : <When at={h.upkeep_until} />,
            text: (h) => h.upkeep_until?.local ?? '',
          },
          {
            id: 'days',
            header: H.daysLeft,
            cell: (h) => daysText(h),
            text: (h) => h.days_left ?? 0,
            align: 'right',
            width: '90px',
          },
          {
            id: 'furniture',
            header: H.furniture,
            cell: (h) => `${String(h.furniture_listed)} / ${String(h.furniture_installed)}`,
            text: (h) => h.furniture_listed,
            align: 'right',
            width: '120px',
          },
          {
            id: 'expiry',
            header: H.nextExpiry,
            cell: (h) => <When at={h.next_furniture_expiry} />,
            text: (h) => h.next_furniture_expiry?.local ?? '',
          },
          {
            id: 'room',
            header: H.room,
            cell: (h) => (h.layer_live ? <Badge tone="ok">{H.live}</Badge> : P.common.none),
            text: (h) => (h.layer_live ? H.live : ''),
            width: '80px',
          },
          {
            id: 'inside',
            header: H.inside,
            cell: (h) => h.players_inside,
            text: (h) => h.players_inside,
            align: 'right',
            width: '70px',
          },
        ];
        const roomCols: Column<HousingRoomDto>[] = [
          {
            id: 'owner',
            header: H.owner,
            cell: (r) => <CharacterLink who={r.owner} />,
            text: (r) => r.owner.name,
          },
          {
            id: 'items',
            header: H.items,
            cell: (r) => r.items,
            text: (r) => r.items,
            align: 'right',
            width: '70px',
          },
          {
            id: 'installed',
            header: H.installed,
            cell: (r) => r.installed,
            text: (r) => r.installed,
            align: 'right',
            width: '90px',
          },
          {
            id: 'pending',
            header: H.pending,
            cell: (r) => r.pending,
            text: (r) => r.pending,
            align: 'right',
            width: '80px',
          },
          {
            id: 'visitors',
            header: H.visitors,
            cell: (r) => r.visitors,
            text: (r) => r.visitors,
            align: 'right',
            width: '80px',
          },
          {
            id: 'layer',
            header: H.layer,
            cell: (r) => r.layer,
            text: (r) => r.layer,
            width: '90px',
          },
          {
            id: 'inside',
            header: H.inside,
            cell: (r) => r.inside,
            text: (r) => r.inside,
            align: 'right',
            width: '70px',
          },
        ];
        return (
          <>
            <section aria-label={H.guildHouses} className="panel-section">
              <h4 className="content-h4">{H.guildHouses}</h4>
              {b.guild_houses.length === 0 ? (
                <p className="adm-muted">{H.noHouses}</p>
              ) : (
                <Table
                  label={H.guildHouses}
                  columns={houseCols}
                  rows={b.guild_houses}
                  rowKey={(h) => String(h.guild.id)}
                />
              )}
            </section>
            <section aria-label={H.rooms} className="panel-section">
              <h4 className="content-h4">{H.rooms}</h4>
              <p className="adm-muted">{H.roomsHint}</p>
              {b.rooms.length === 0 ? (
                <p className="adm-muted">{H.noRooms}</p>
              ) : (
                <Table
                  label={H.rooms}
                  columns={roomCols}
                  rows={b.rooms}
                  rowKey={(r) => String(r.owner.id)}
                />
              )}
            </section>
          </>
        );
      }}
    </PanelFrame>
  );
}
