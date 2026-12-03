//! Party chat (Plan/21 §10.4; WP-SOCIAL-03): `/p` and the `PartyChat` delivery.

use super::filter::{ChatChannel, delivers};
use crate::admin::chat_tap::{self, ChatChannel as TapChannel};
use crate::chat::ingress::{SnoopKind, snoop_copy};
use crate::chat::{actor, send_to};
use crate::ctx::{GameCtx, PlayerRef, Services};
use crate::outbox::Audience;
use crate::social::party::wire::ERROR_NOPARTY;
use flyff_common::{CharacterId, ObjId};
use flyff_proto::pb;

/// `route::party(g, speaker, text)` (21 §10.4): a speaker that is a member of its party sends `PartyChat{obj_id:
/// speaker, name, text}` to every online member, itself included, in any world (`Audience::Party`); a speaker
/// without a party gets `ErrorParty{202}`. The text is already cleaned by `channel_text`; `DONTALK_MODE` does not
/// block party chat. Then `snoop_copy(Party)` once per member the line reached (23 §6.12; a member who ignores the
/// speaker or has no socket received nothing and gets no copy).
pub fn party(svc: &mut Services, ctx: &mut GameCtx<'_>, speaker: PlayerRef, text: &str) {
    let Some(a) = actor(ctx, speaker) else {
        return;
    };
    let Some(pid) = svc.social.party.party_of(a.character) else {
        send_to(
            ctx,
            speaker,
            pb::ErrorParty {
                code: ERROR_NOPARTY,
                skill: 0,
            },
        );
        return;
    };
    let msg = pb::PartyChat {
        obj_id: speaker.0.0,
        name: a.name.clone(),
        text: text.to_owned(),
    };
    let speaker_obj = speaker.0;
    super::broadcast_filtered(
        svc,
        ctx,
        ObjId::NULL,
        Audience::Party(pid),
        msg,
        |_, listener, worlds| delivers(svc, worlds, listener, speaker_obj, ChatChannel::Party),
    );
    // the members the line reached: online with a session (the audience resolver skips a lingering avatar) and past the
    // delivery filter (ignorers get nothing, so they get no copy), in party order
    let reached: Vec<CharacterId> = svc
        .social
        .party_members_online(pid)
        .into_iter()
        .filter(|o| ctx.session_of(PlayerRef(*o)).is_some())
        .filter(|o| delivers(svc, ctx.worlds, *o, speaker_obj, ChatChannel::Party))
        .filter_map(|o| ctx.player(PlayerRef(o)))
        .filter_map(|m| m.player().map(|p| p.ident.character_id))
        .collect();
    for l in reached {
        snoop_copy(svc, ctx, SnoopKind::Party, speaker, l, text);
    }
    // the admin console's chat tap (25 §4.9): one line per message, not per listener
    chat_tap::record(svc, ctx, speaker, TapChannel::Party, None, text);
}
