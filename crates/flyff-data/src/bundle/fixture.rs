//! A small hand-built data set for tests of the exporter and the clients of the bundles (no proprietary data):
//! 20 items, 3 movers, 2 NPCs (one vendor), a world with a continent, model entries, every table the bundles
//! project, and the client-only data. [`synthetic`] gives `(GameData, ClientData, paths)`; the vitest fixtures of
//! `web/test/fixtures/bundles/` are exported from it (`cargo xtask gen-data-types` keeps them current).

// the data is built from literals: an out-of-range index is a bug in the fixture, not a malformed input
#![allow(clippy::indexing_slicing, clippy::field_reassign_with_default)]

use crate::character::{NpcBuffSkill, NpcDef, NpcFigure, VendorStockEntry};
use crate::client::{
    Applet, Atlas, AtlasSprite, Control, GuideStep, HelpEntry, HelpTreeNode, MapMonsterEntry,
    MapMonsterInfo, RainbowMarker, TerrainTex,
};
use crate::client_data::ClientData;
use crate::events::generic_event::GenericEvent;
use crate::exp_table::{ExpCharacterRow, ExpPartyRow, ExpPartySkillRow, SetItemAvail};
use crate::game_data::GameData;
use crate::items_ext::accessory::AccessoryDef;
use crate::items_ext::exchange::{ExchangeMenu, ExchangePay, ExchangeSet};
use crate::items_ext::item_etc::{PiercingDef, RandomOptItemDef, SetAvail, SetElem, SetItemDef};
use crate::items_ext::pet::PetAvailParam;
use crate::items_ext::random_option::{RandomOptionDst, RandomOptionGroup};
use crate::items_ext::ultimate::{GemAbilityDef, GemAbilityRow};
use crate::job_item::JobItems;
use crate::models::ModelElem;
use crate::names::NameRules;
use crate::props::ctrl::CtrlProp;
use crate::props::item::ItemProp;
use crate::props::job::{JobInfo, JobProp};
use crate::props::motion::MotionProp;
use crate::props::mover::MoverProp;
use crate::props::skill_add::AddSkillProp;
use crate::rules::pk_setting::PropensityPenalty;
use crate::social::couple::CoupleItem;
use crate::social::guild::{GuildBuffDef, GuildLevelRow};
use crate::social::honor::HonorTitle;
use crate::social::lord::LordSkill;
use crate::teleport16::Teleport16;
use crate::types::NULL_ID;
use crate::world_list::WorldDef;
use crate::worlds::{
    ContinentDef, RI_ATTRIBUTE, RI_BEGIN, RI_TRIGGER, RegionDef, WldSettings, WorldFolderData,
};
use flyff_common::defs::define::{
    MODELTYPE_ANIMATED_MESH, MODELTYPE_SFX, OT_ITEM, OT_MOVER, OT_SFX,
};
use flyff_common::defs::itemkind;
use std::collections::BTreeSet;

fn item(id: u32, name: &str) -> ItemProp {
    ItemProp {
        ver: 6,
        id,
        name: name.to_owned(),
        name_key: Some(format!("IDS_PROPITEM_TXT_{id:06}")),
        num: 1,
        pack_max: 1,
        cost: 50 + id,
        item_kind1: 1,
        item_kind2: 2,
        item_kind3: 3,
        item_rare: NULL_ID,
        attack_speed: 0.085,
        ability_min: 1,
        ability_max: 9,
        dest_param: [1, NULL_ID, NULL_ID],
        adj_param_val: [10, 0, 0],
        icon: format!("itm_{name}.dds").replace(' ', ""),
        description: format!("The {name}."),
        description_key: Some(format!("IDS_PROPITEM_TXT_{:06}", id + 1)),
        ..ItemProp::default()
    }
}

fn region(index: u32, rect: [i32; 4], key: &str) -> RegionDef {
    RegionDef {
        version: 3,
        obj_type: 6,
        index,
        pos: [0.0; 3],
        attribute: 0x40,
        music: 8,
        direct_music: false,
        script: String::new(),
        sound: String::new(),
        tele_world: 0,
        tele_pos: [0.0; 3],
        rect,
        key: key.to_owned(),
        target_key: false,
        req: None,
        title: Some(format!("Region {key}")),
        desc: None,
        title_key: None,
        desc_key: None,
    }
}

fn model(
    ot: u32,
    index: u32,
    name: &str,
    ty: u32,
    part: &str,
    motions: &[(u32, &str)],
) -> ModelElem {
    ModelElem {
        obj_type: ot,
        index,
        name: name.to_owned(),
        model_type: ty,
        part: part.to_owned(),
        fly: false,
        distant: 1,
        pick: true,
        scale: 1.5,
        trans: false,
        shadow: true,
        texture_ex: 0,
        render_flag: 1,
        motion_max: motions.iter().map(|(m, _)| m + 1).max().unwrap_or(0),
        motions: motions.iter().map(|(m, s)| (*m, (*s).to_owned())).collect(),
        folder_path: Vec::new(),
    }
}

fn applet(name: &str, id: i32, controls: Vec<Control>) -> Applet {
    Applet {
        name: name.to_owned(),
        id,
        texture: "WndTile00.tga".to_owned(),
        tile: true,
        w: 200,
        h: 120,
        style: 0x0241_0000,
        d3d_format: 26,
        title: format!("{name} window"),
        help_key: "Help".to_owned(),
        controls,
    }
}

fn control(wtype: u32, name: &str, id: i32, rect: [i32; 4]) -> Control {
    Control {
        wtype,
        name: name.to_owned(),
        id,
        texture: "ButtOk.tga".to_owned(),
        tile: false,
        rect,
        style: 0x0022_0010,
        visible: true,
        group: false,
        disabled: false,
        tab_stop: false,
        caption: "OK".to_owned(),
        tooltip: String::new(),
    }
}

/// The game data of the synthetic set.
pub fn synthetic_game() -> GameData {
    let mut g = GameData::default();
    // texts
    g.texts.set(0, "hello", 0xffff_ffff);
    g.texts.set(3, "three %s", 0xffff_0000);
    g.texts.set(10, "ten", 0xff99_cc00);
    // items: 20 rows, one ultimate weapon with the client name rule, a few kinds
    for i in 0..20u32 {
        let mut p = item(100 + i, &format!("Item {i}"));
        if i == 5 {
            p.name = "Ultimate Sword @".to_owned();
            p.item_kind2 = itemkind::IK2_WEAPON_DIRECT;
            p.refer_stat1 = itemkind::WEAPON_ULTIMATE;
        }
        if i == 6 {
            p.flag = 1;
            p.attack_speed = 0.1;
        }
        let _ = g.items.insert(p.id, p);
    }
    // skills, party skills, add-skills, job skill lists
    for (id, name) in [(1u32, "Cleanhit"), (2, "Slash")] {
        let mut s = item(id, name);
        s.item_kind1 = 0;
        s.req_dis_lv = id;
        s.expert_max = 10;
        s.sub_define = 5;
        let _ = g.skills.insert(id, s);
    }
    let _ = g.party_skills.insert(1, item(1, "Leadership"));
    for (id, lvl) in [(5u32, 1u32), (6, 2), (7, 3)] {
        let _ = g.add_skills.insert(
            id,
            AddSkillProp {
                id,
                skill_id: 1,
                skill_lvl: lvl,
                ability_min: 10 * lvl,
                ability_max: 12 * lvl,
                cooldown: 3000,
                ..AddSkillProp::default()
            },
        );
    }
    g.job_skills.by_job[0] = vec![1, 2];
    // movers and ctrls (the AI block must never reach the bundle)
    for (id, name) in [(10u32, "Aibatt"), (11, "Mushpoie"), (12, "Giant")] {
        let mut m = MoverProp {
            id,
            name: name.to_owned(),
            name_key: Some(format!("IDS_PROPMOVER_TXT_{id:06}")),
            level: id,
            speed: 0.075,
            frame: 1.0,
            exp_value: 3_700_000_000 + i64::from(id),
            ..MoverProp::default()
        };
        m.ex.drops.max_item = 3;
        let _ = g.movers.insert(id, m);
    }
    for (id, name) in [(1u32, "Chest"), (2, "Door")] {
        let _ = g.ctrls.insert(
            id,
            CtrlProp {
                id,
                name: name.to_owned(),
                ctrl_kind1: 1,
                ..CtrlProp::default()
            },
        );
    }
    let _ = g.emotes.insert(
        1,
        MotionProp {
            ver: 6,
            id: 1,
            motion: 100,
            icon: "mot_baseSit.dds".to_owned(),
            play: 1,
            name: "Sit".to_owned(),
            desc: "Sit down.".to_owned(),
        },
    );
    // NPCs: a scripted vendor with a full stock tab and a plain one
    let mut vendor = NpcDef::new("MaFl_Vendor", 0);
    vendor.name = "Vendor".to_owned();
    vendor.portrait = "Char_Vendor.tga".to_owned();
    vendor.dialog_file = Some("MaFl_Vendor.txt".to_owned());
    vendor.dialog_key = Some("mafl_vendor".to_owned());
    vendor.structure = 3;
    vendor.music = 200;
    vendor.figure = Some(NpcFigure {
        mover: 11,
        hair_mesh: 2,
        hair_color: 0xff11_2233,
        head_mesh: 1,
    });
    vendor.equip = vec![100, 101];
    vendor.menus = vec![1, 5];
    vendor.vendor.vendor_type = 0;
    vendor.vendor.tabs[0].title = "Weapons".to_owned();
    vendor.vendor.tabs[0].stock = vec![
        VendorStockEntry {
            item: 100,
            count: 1,
            hit_point: 0,
        },
        VendorStockEntry {
            item: 101,
            count: 9999,
            hit_point: 0,
        },
    ];
    vendor.buff_skills = vec![NpcBuffSkill {
        skill: 1,
        level: 2,
        min_player_lv: 1,
        max_player_lv: 60,
        time_ms: 600_000,
    }];
    vendor.teleports = vec![[100.5, 200.25]];
    g.npcs.by_key.insert("mafl_vendor".to_owned(), vendor);
    let mut plain = NpcDef::new("MaFl_Plain", 0);
    plain.name = "Plain".to_owned();
    g.npcs.by_key.insert("mafl_plain".to_owned(), plain);
    // world: one folder with a trigger region, an attribute region and a (filtered) begin region
    g.worlds.worlds.insert(
        1,
        WorldDef {
            id: 1,
            define_name: "WI_WORLD_MADRIGAL".to_owned(),
            folder: "WdMadrigal".to_owned(),
            title: "Madrigal".to_owned(),
            loadable: true,
        },
    );
    g.worlds.worlds.insert(
        2,
        WorldDef {
            id: 2,
            define_name: "WI_WORLD_GONE".to_owned(),
            folder: "WdGone".to_owned(),
            title: String::new(),
            loadable: false,
        },
    );
    let settings = WldSettings {
        size: (30, 30),
        sky: [
            Some("skybox01.dds".to_owned()),
            None,
            Some("Default".to_owned()),
        ],
        sun: Some("sundisk.bmp".to_owned()),
        light24: Some(vec![[1.0, 0.5, 0.25, 0.0, 0.0, 0.0]]),
        ..WldSettings::default()
    };
    g.worlds.folders.insert(
        "wdmadrigal".to_owned(),
        WorldFolderData {
            name: "WdMadrigal".to_owned(),
            world_ids: vec![1],
            settings,
            regions: vec![
                region(RI_TRIGGER, [10, 20, 30, 40], "gate"),
                region(RI_BEGIN, [0, 0, 5, 5], "begin"),
                region(RI_ATTRIBUTE, [-5, -5, 5, 5], "safe"),
            ],
            respawns: Vec::new(),
            continents: vec![ContinentDef {
                town: true,
                use_envir: true,
                use_real_data: true,
                name: "Flaris".to_owned(),
                id: 1,
                ambient: Some([0.5, 0.5, 0.5]),
                diffuse: None,
                fog: Some((70.0, 400.0)),
                weather: None,
                sky: None,
                cloud: None,
                vertices: vec![[0.0, 0.0, 0.0], [10.0, 0.0, 0.0], [10.0, 0.0, 10.0]],
            }],
            patrols: Vec::new(),
        },
    );
    // models: a mover with motions, an item, an sfx with a sound
    let _ = g.models.insert(model(
        OT_MOVER,
        11,
        "Mushpoie",
        MODELTYPE_ANIMATED_MESH,
        "",
        &[(0, "stand"), (1, "walk")],
    ));
    let _ = g
        .models
        .insert(model(OT_ITEM, 100, "WeaSwo01", 1, "WeaSwo01", &[]));
    let _ = g.models.insert(model(
        OT_SFX,
        77,
        "HitSword01",
        MODELTYPE_SFX,
        "HitSword.wav",
        &[],
    ));
    let _ = g
        .models
        .insert(model(OT_SFX, 78, "Gone", MODELTYPE_SFX, "", &[]));
    // jobs and the rule tables
    g.jobs.info[0] = Some(JobInfo {
        name: "Vagrant".to_owned(),
        job_base: 0,
        job_type: 0,
    });
    g.jobs.info[1] = Some(JobInfo {
        name: "Mercenary".to_owned(),
        job_base: 0,
        job_type: 1,
    });
    g.jobs.props[0] = Some(JobProp {
        attack_speed: 1.0,
        factor_max_hp: 0.5,
        ..JobProp::default()
    });
    g.job_items.jobs.insert(0, JobItems::default());
    if let Some(j) = g.job_items.jobs.get_mut(&0) {
        j.equip[0] = [200, 201];
        j.equip[1] = [202, 203];
        j.equip[2] = [NULL_ID, NULL_ID];
        j.equip[3] = [204, 204];
    }
    g.exp.character = vec![
        ExpCharacterRow::default(),
        ExpCharacterRow {
            exp1: 14,
            exp2: 3,
            lp_point: 1,
            limit_exp: 20,
        },
        ExpCharacterRow {
            exp1: 22_353_256_174,
            exp2: 0,
            lp_point: 2,
            limit_exp: 0,
        },
    ];
    g.exp.party = vec![ExpPartyRow { exp: 5, point: 6 }];
    g.exp.party_skill = vec![ExpPartySkillRow { exp: 10, level: 2 }];
    g.exp.upitem[0][1] = 7;
    g.exp.set_item_avail = vec![SetItemAvail {
        hit_rate: 1,
        block: 2,
        max_hit_point_rate: 3,
        attack_power_rate: 4,
        added: 5,
    }];
    g.guild.levels = vec![GuildLevelRow {
        pxp_count: 10,
        penya: 1000,
        max_member: 15,
    }];
    g.guild.buffs = vec![GuildBuffDef {
        item: 25001,
        min_level: 5,
        member_count: 1,
        member_online: 1,
    }];
    g.couple.level_exp = vec![0, 14];
    g.couple.items = vec![Vec::new(), vec![CoupleItem::default()]];
    g.couple.skill_kinds = vec![26720];
    g.couple.skill_levels = vec![(1, vec![1])];
    g.pk.general_color = 0xffff_ffff;
    g.pk.limit_level = 20;
    g.pk.penalties = vec![PropensityPenalty {
        step: 1,
        min: 0,
        max: 10,
        ..PropensityPenalty::default()
    }];
    g.etc.structures.insert(3, "Quest Office".to_owned());
    g.etc.guild_appellations.insert(0, "Master".to_owned());
    g.teleports16 = vec![
        Teleport16 {
            world: 1,
            pos: [1.0, 2.0, 3.0],
            name: "Flaris".to_owned(),
            desc: "Start town".to_owned(),
            image: "tp_flaris.png".to_owned(),
            boss: 0,
            min_level: 60,
            max_level: 30, // the client turns this into 129
            class: 0,
            cooldown: 300,
            boss_drops: Vec::new(),
        },
        Teleport16 {
            max_level: 90,
            ..Teleport16::default()
        },
    ];
    g.lord.skills = vec![LordSkill {
        id: 0,
        kind: 2,
        name: "Lord's Cheer".to_owned(),
        desc: "More exp".to_owned(),
        target: 3,
        item: NULL_ID,
        cooltime: 10,
        icon: "skill_sklKing01.dds".to_owned(),
        passive: 0,
        src_sfx: 1898,
        dst_sfx: NULL_ID,
        range: 8.0,
    }];
    g.generic_events = vec![GenericEvent {
        id: 531,
        flag: 1 << 31,
        title: "Play For Rewards".to_owned(),
        begin: [2009, 11, 11, 0],
        end: [2009, 12, 16, 0],
        ..GenericEvent::default()
    }];
    g.honor.titles = vec![
        HonorTitle {
            id: 0,
            large_group: 2,
            small_group: 80,
            need: 500,
            title: "Energizer Bunny".to_owned(),
        },
        HonorTitle {
            id: 1,
            large_group: 3,
            small_group: 90,
            need: -1,
            title: "Casanova".to_owned(),
        },
    ];
    g.name_rules = NameRules {
        invalid_substrings: vec!["gm".to_owned(), "shade".to_owned()],
        allowed_letters: Some(
            (b'A'..=b'Z')
                .chain(b'a'..=b'z')
                .chain(b'0'..=b'9')
                .collect(),
        ),
        vendor_allowed_letters: None,
    };
    g.dialog_text.lines = vec!["Hello".to_owned(), "Bye".to_owned()];
    g.enchant.limit_level = [3, 6, 9];
    // ---- tickets (task ui-minigames): one ticket and one layer line
    g.tickets.tickets.insert(
        105,
        crate::items_ext::ticket::TicketProp {
            world: 2,
            pos: [100.0, 5.0, 200.0],
        },
    );
    g.tickets.layers.push((2, 1));
    g.enchant.level_scale[0][0] = 1.5;
    g.item_etc.piercing = vec![PiercingDef {
        item: 100,
        params: vec![[1, 5], [2, 6]],
    }];
    g.item_etc.set_items = vec![SetItemDef {
        id: 19,
        name: "Flaris Set".to_owned(),
        elems: vec![SetElem {
            item: 100,
            parts: 4,
        }],
        avail: vec![SetAvail {
            dst: 1,
            adj: 5,
            equiped: 2,
        }],
    }];
    g.item_etc.random_opt_items = vec![RandomOptItemDef {
        id: 1,
        name: "Lucky".to_owned(),
        level: 10,
        prob: 100,
        params: vec![[3, 4]],
    }];
    g.accessory.items = vec![AccessoryDef {
        item: 101,
        levels: vec![vec![[1, 5]], vec![], vec![[1, 6]]],
    }];
    g.random_option.groups = vec![RandomOptionGroup {
        kind: "Awakening".to_owned(),
        a: 0,
        b: 0,
        c: 100,
        dsts: vec![RandomOptionDst {
            dst: 1,
            n: 7,
            values: vec![[25, 20_000_000], [22, 30_000_000]],
        }],
    }];
    g.ultimate.gem_ability = vec![GemAbilityDef {
        dst: 1,
        rows: vec![GemAbilityRow {
            gem: 10,
            gem06: 11,
            values: vec![3, 5, 8, 10, 15],
        }],
    }];
    g.pet.avail = vec![PetAvailParam {
        dst: 1,
        values: vec![1, 2, 4, 7, 11, 16, 22, 29, 37],
        item: 500,
        movers: vec![600, 601, 602],
        prob: 2500,
    }];
    g.pet.max_energy = vec![180, 300];
    g.pet.feed_energy = [vec![[1, 575, 7, 14]], vec![[1, 575, 28, 28]]];
    g.exchange.menus = vec![ExchangeMenu {
        menu: 57,
        desc_tids: vec![1, 3],
        sets: vec![ExchangeSet {
            tid: 3,
            result_msgs: vec![0, 10],
            conditions: vec![[100, 30]],
            condition_points: vec![[3, 5]],
            removes: vec![[100, 30]],
            remove_points: Vec::new(),
            pay_num: 1,
            pays: vec![ExchangePay {
                item: 101,
                count: 1,
                prob: 1_000_000,
                flag: 0,
            }],
        }],
    }];
    g
}

/// The client-only data of the synthetic set.
pub fn synthetic_client() -> ClientData {
    let mut c = ClientData::default();
    c.layouts = vec![
        applet(
            "APP_CONFIRM_BUY",
            100,
            vec![
                control(1, "WIDC_OK", 3, [44, 92, 116, 112]),
                control(10, "WIDC_NOPE", -1, [0, 0, 10, 10]),
            ],
        ),
        applet("APP_EMPTY", 101, Vec::new()),
    ];
    c.sounds.insert(0, "InfClick.wav".to_owned());
    c.sounds.insert(5, String::new());
    c.sounds.insert(6, "Gone.wav".to_owned());
    c.music.insert(1, "music\\BgmTitle.ogg".to_owned());
    c.music.insert(2, "music\\Missing.ogg".to_owned());
    c.terrain = vec![
        TerrainTex {
            folder: String::new(),
            id: 0,
            frames: 0,
            file: "default.dds".to_owned(),
            block: 0,
            sound: String::new(),
            group_path: Vec::new(),
        },
        TerrainTex {
            folder: "water1".to_owned(),
            id: 20,
            frames: 0,
            file: "water_riverAni0001.dds".to_owned(),
            block: 0,
            sound: String::new(),
            group_path: vec![("water".to_owned(), 2), ("water1".to_owned(), 54)],
        },
    ];
    c.atlases.insert(
        "theme/navigator.inc".to_owned(),
        Atlas {
            texture: "theme/imgnavobj.bmp".to_owned(),
            color_key: 0xffff_00ff,
            multi_language: false,
            number: 3,
            size: (128, 64),
            sprites: vec![
                AtlasSprite {
                    w: 5,
                    h: 5,
                    x: 0,
                    y: 0,
                    flip: 0,
                    uv: None,
                    center: Some((0, 0)),
                },
                AtlasSprite {
                    w: 7,
                    h: 7,
                    x: 9,
                    y: 9,
                    flip: 3,
                    uv: None,
                    center: None,
                },
                AtlasSprite {
                    w: 32,
                    h: 32,
                    x: 0,
                    y: 0,
                    flip: 0,
                    uv: Some([0.0, 0.0, 0.25, 0.0, 0.0, 0.5, 0.25, 0.5]),
                    center: None,
                },
            ],
        },
    );
    c.atlases
        .insert("theme/openning.inc".to_owned(), Atlas::default());
    c.help
        .topics
        .insert("Help".to_owned(), "   one\n\n   two\n\n   ".to_owned());
    c.help.tree = vec![HelpTreeNode {
        key: "Root".to_owned(),
        children: vec![HelpTreeNode {
            key: "Leaf".to_owned(),
            children: Vec::new(),
        }],
    }];
    c.help.faq = vec![HelpEntry {
        key: "Q?".to_owned(),
        text: "    A.".to_owned(),
    }];
    c.help.tips = vec!["    A tip.".to_owned()];
    c.help.tutorial = vec![HelpEntry {
        key: "Title".to_owned(),
        text: "Content".to_owned(),
    }];
    c.help.guide = vec![GuideStep {
        event: 1,
        beginner: true,
        text: "Guide".to_owned(),
        sequence: 1,
        level: 1,
        ..GuideStep::default()
    }];
    c.panels
        .insert("notice_eng".to_owned(), "#bWelcome#nb".to_owned());
    c.panels
        .insert("smeltjewel".to_owned(), "Smelt text".to_owned());
    c.text_emotions.insert(0, "laugh".to_owned());
    c.text_emotions.insert(1, "sad".to_owned());
    c.chat_filter = vec![("bad".to_owned(), "***".to_owned())];
    c.patrol_destinations.insert(2, "Darkon 1".to_owned());
    c.map_monsters = vec![MapMonsterInfo {
        map: 1,
        atlas: "theme/texmapmonster_darkon12.inc".to_owned(),
        entries: vec![MapMonsterEntry {
            frame: 0,
            movers: vec![10, 11],
            pos: (595, 502),
            size: (40, 40),
            drop_item: 100,
        }],
    }];
    c.rainbow_markers = vec![RainbowMarker {
        frame: 0,
        map: 3,
        total_pos: (1003, 453),
        map_pos: (780, 217),
        size: (40, 40),
    }];
    c
}

/// The paths that exist in the synthetic set (the `null` rules of `sounds`, `music`, `models`, `sfx-table`).
pub fn synthetic_files() -> BTreeSet<String> {
    [
        "sound/infclick.wav",
        "music/bgmtitle.ogg",
        "model/mvr_mushpoie.chr",
        "model/mvr_mushpoie_stand.ani",
        "model/item_weaswo01.o3d",
        "sfx/sfx_hitsword01.sfx",
        "char/char_vendor.tga",
    ]
    .iter()
    .map(|s| (*s).to_owned())
    .collect()
}

/// `(game data, client data, existing paths)` of the synthetic set.
pub fn synthetic() -> (GameData, ClientData, BTreeSet<String>) {
    (synthetic_game(), synthetic_client(), synthetic_files())
}
