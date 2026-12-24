import { TeamValidator } from '../../sim/team-validator';
import { Teams } from '../../sim/teams';
// New file: server/chat-plugins/pokeguys-draft.ts
// Season 1 private dashboard. The sole API action here is draft_mine.
const PAGE = 'pokeguysdraft';
const SEASON = 1;
const title = 'Draft Tournament';
const requests = new WeakMap<Connection, object>();

type Registration = {
    season: number;
    phase: string;
    owned: string[];
    locked: boolean;
    canEdit: boolean;
    sets: {speciesId: string}[];
};

function escapeText(value: string) {
    return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;').replace(/'/g, '&#39;').replace(/[\r\n]/g, ' ');
}

function frame(body: string) {
    return '<div class="pad" style="max-width:800px;margin:auto;padding:16px">' +
        '<h1>Draft Tournament</h1><p>Season 1 · Gen 4 Singles · Best of 1</p>' +
        body + '</div>';
}

const refresh = '<button class="button" name="send" value="/pgdraftrefresh">Refresh</button>';
const catalogue = '<button class="button" name="send" value="/join view-pokeguyscatalogue">Pokémon Catalogue</button>';
const auction = '<button class="button" name="send" value="/join view-pokeguysauction">Auction room</button>';

function renderDraft(r: Registration, name: string) {
    if (r.season !== SEASON || typeof r.phase !== 'string' ||
        typeof r.locked !== 'boolean' || typeof r.canEdit !== 'boolean' ||
        !Array.isArray(r.owned) || !Array.isArray(r.sets) || r.owned.length > 9 ||
        new Set(r.owned).size !== r.owned.length ||
        r.owned.some(id => typeof id !== 'string' || !/^[a-z0-9]{1,60}$/.test(id))) {
        throw new Error('Unexpected registration data');
    }
    const saved = new Set(r.sets.map(s => s.speciesId));
    if (saved.size !== r.sets.length || r.sets.some(s => !r.owned.includes(s.speciesId))) {
        throw new Error('Unexpected roster');
    }
    const status = r.locked ? 'Locked' : r.canEdit ?
        (saved.size === 9 ? 'Submitted' : 'Open') : 'Closed';
    const note = r.phase === 'SETUP' ? 'The auction hasn’t started yet.' :
        r.phase === 'AUCTION' ? 'Refresh after a purchase to see your updated roster.' :
        r.locked ? 'Your builds are locked. Held items can still change.' :
        r.canEdit ? 'This page currently shows registration status only.' : '';
    const rows = r.owned.map(id => {
        const mon = Dex.species.get(id);
        const label = mon.exists ? mon.name : id;
        return '<tr><td style="padding:8px 0"><psicon pokemon="' + id + '" /> <strong>' +
            escapeText(label) + '</strong></td><td>' +
            (saved.has(id) ? (r.locked ? 'Locked' : 'Saved') : 'No set saved') + '</td></tr>';
    }).join('');
    return frame(
        '<p>' + refresh + ' ' + auction + ' ' + catalogue + '</p>' +
        '<div class="infobox" style="padding:14px;margin:12px 0"><strong>' + escapeText(name) +
        '</strong> · Phase: ' + escapeText(r.phase.replace(/_/g, ' ')) +
        '<p>Registration: <strong>' + status + '</strong> · ' + saved.size + '/9 sets saved</p>' +
        (note ? '<p>' + note + '</p>' : '') + '</div>' +
        '<div class="pokeguys-draft-picker"></div>' +
'<div class="infobox" style="padding:14px"><h2 style="margin-top:0">Your private roster · ' +
        r.owned.length + '/9 Pokémon</h2>' +
        (rows ? '<table style="width:100%;text-align:left"><thead><tr><th>Pokémon</th>' +
            '<th>Registration</th></tr></thead><tbody>' + rows + '</tbody></table>' :
            '<p>No Pokémon purchased yet.</p>') + '</div>' +
        '<h3>Season format</h3><p>Five round robin matches per coach. All six coaches qualify for the playoffs. ' +
        'The top two seeds receive a first-round bye.</p>'
    );
}

function validateDraftTeam(packed: string) {
    if (!packed || packed.length > 20000) {
        throw new Error('Invalid team data.');
    }

    const team = Teams.unpack(packed);

    if (!team || team.length !== 9) {
        throw new Error('Your draft team must contain exactly 9 Pokémon.');
    }

    const validator = new TeamValidator('gen4pokeguysdraft');

    const problems = validator.validateTeam(team);

    if (problems?.length) {
        throw new Error(problems.join('\n'));
    }

    const dex = Dex.mod('gen4');

    return team.map(set => {
        const species = dex.species.get(set.species);

        return {
            speciesId: toID(species.baseSpecies),
            form: species.id,
            ability: toID(set.ability),
            nature: toID(set.nature || 'Serious'),

            moves: set.moves.map(move => toID(move)),

            evs: {
                hp: set.evs?.hp ?? 0,
                atk: set.evs?.atk ?? 0,
                def: set.evs?.def ?? 0,
                spa: set.evs?.spa ?? 0,
                spd: set.evs?.spd ?? 0,
                spe: set.evs?.spe ?? 0,
            },

            ivs: {
                hp: set.ivs?.hp ?? 31,
                atk: set.ivs?.atk ?? 31,
                def: set.ivs?.def ?? 31,
                spa: set.ivs?.spa ?? 31,
                spd: set.ivs?.spd ?? 31,
                spe: set.ivs?.spe ?? 31,
            },
        };
    });
}
async function saveDraftTeam(user: User, packed: string) {
    if (!user.named || !user.registered) {
        throw new Error('Please sign in first.');
    }

    const actorId = user.id;
    const team = validateDraftTeam(packed);

    const url = process.env.POKEGUYS_AUCTION_API_URL?.trim();
    const secret = process.env.POKEGUYS_AUCTION_API_SECRET?.trim();

    if (!url || !secret) {
        throw new Error('Auction API configuration is missing.');
    }

    const response = await fetch(url, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
        },
        body: JSON.stringify({
            action: 'draft_save',
            season: SEASON,
            actorId,
            secret,
            team,
        }),
        signal: AbortSignal.timeout(25000),
    });

    if (!response.ok) {
        throw new Error('Unable to connect to the registration API.');
    }

    const data = await response.json() as {
        ok: boolean;
        error?: string;
        registration?: Registration;
    };

    if (
        data.ok !== true ||
        !data.registration ||
        data.registration.sets.length !== 9
    ) {
        throw new Error(
            data.error || 'Team registration could not be confirmed.'
        );
    }

    return data.registration;
}
function checkDraftRoster(owned: string[], target: string) {
    const ids = target.split(',');

    if (ids.length !== 9 ||
        ids.some(id => !/^[a-z0-9]{1,60}$/.test(id))) {
        return 'Select exactly nine Pokémon.';
    }

    const selected = new Set<string>();

    for (const id of ids) {
        const mon = Dex.mod('gen4').species.get(id);

        if (!mon.exists || mon.gen > 4) {
            return 'Unknown Gen 4 species.';
        }

        const base = toID(mon.baseSpecies);

        if (selected.has(base)) {
            return 'Duplicate species. Different forms count as one species.';
        }

        selected.add(base);
    }

    if (owned.length !== 9) {
        return 'You own ' + owned.length +
            '/9 Pokémon. Finish the auction first.';
    }

    if (!owned.every(id => selected.has(id))) {
        return 'Your team differs from your auction roster.';
    }

    return 'All nine species match your roster. Nothing saved.';
}

async function loadDraft(user: User, connection: Connection, preview?: string) {
    const ticket = {};
    requests.set(connection, ticket);
    const actorId = user.id;
    if (!user.named || !user.registered || connection.user !== user) {
        return frame('<p>Sign in to PokeGuys, then reopen this page.</p>');
    }
    const url = process.env.POKEGUYS_AUCTION_API_URL?.trim();
    const secret = process.env.POKEGUYS_AUCTION_API_SECRET?.trim();
    if (!url || !secret) return frame('<p>Auction API configuration is missing.</p>');
    let html: string;
    try {
        const response = await fetch(url, {
            method: 'POST', headers: {'Content-Type': 'application/json'},
            body: JSON.stringify({action: 'draft_mine', season: SEASON, actorId, secret}),
            signal: AbortSignal.timeout(25000),
        });
        if (!response.ok) throw new Error('Request failed');
        const data = await response.json() as {ok: boolean; registration?: Registration; error?: string};
        if (data.ok === true && data.registration) {
           html = renderDraft(data.registration, user.name)
    + await pgDraftBoard(actorId);

if (preview !== undefined) {
    html = '<div class="infobox"><strong>' +
        escapeText(checkDraftRoster(data.registration.owned, preview)) +
        '</strong></div>' + html;
}
        } else if (data.error === 'Not a participant in this season.' || data.error === 'Coach account required.') {
            html = frame('<p>This account isn’t a Season 1 coach.</p>' + catalogue);
        } else if (data.error?.startsWith('Registration paused until trade ownership')) {
            html = frame('<p>Registration is paused while trades are reconciled.</p>' + refresh);
        } else {
            html = frame('<p>Could not verify registration. Ask the league administrator to check the deployment.</p>' + refresh);
        }
    } catch {
        html = frame('<p>Could not load your roster. Refresh to try again.</p>' + refresh);
    }
    if (requests.get(connection) !== ticket || connection.user !== user || user.id !== actorId ||
        !user.named || !user.registered || !connection.openPages?.has(PAGE)) return;
    return html;
}

export const pages: Chat.PageTable = {
    async pokeguysdraft(query, user, connection) {
        this.title = title;
        if (this.pageid.replace(/^view-/, '') !== PAGE) return frame('<p>Open /join view-pokeguysdraft.</p>');
        return await loadDraft(user, connection);
    },
};

export const commands: Chat.ChatCommands = {
	    async pgdraftsubmit(target, room, user, connection) {
        if (!user.named || !user.registered) {
            return this.errorReply('Please sign in first.');
        }

        if (!connection.openPages?.has(PAGE)) {
            return this.errorReply('Open the Draft Tournament page first.');
        }

        if (!target || target.length > 60000) {
            return this.errorReply('Invalid team submission.');
        }

        const actorId = user.id;
        const ticket = {};
        requests.set(connection, ticket);

        let html: string;

        try {
            const packed = decodeURIComponent(target.trim());
            const registration = await saveDraftTeam(user, packed);

            html =
                '<div class="infobox" style="padding:14px">' +
                '<strong style="color:green">' +
                'Team registered successfully! 9/9 Pokémon saved.' +
                '</strong><p>You can edit and resubmit your team ' +
                'until the tournament begins.</p></div>' +
                renderDraft(registration, user.name)
    + await pgDraftBoard(actorId);

        } catch (error) {
            if (requests.get(connection) !== ticket ||
                connection.user !== user ||
                user.id !== actorId ||
                !connection.openPages?.has(PAGE)) return;

            const message = error instanceof Error ?
                error.message : 'Registration failed.';

            connection.send(
                '|popup|' + message.replace(/[\r\n|]+/g, ' ')
            );
            return;
        }

        if (requests.get(connection) !== ticket ||
            connection.user !== user ||
            user.id !== actorId ||
            !user.registered ||
            !connection.openPages?.has(PAGE)) return;

        connection.send(
            '>view-' + PAGE + '\n|pagehtml|' + html
        );
    },
	    pgdrafttest(target, room, user) {
        this.checkCan('lockdown');

        const team = Teams.import(`
Mewtwo
Ability: Pressure
EVs: 252 SpA / 4 SpD / 252 Spe
Timid Nature
- Hidden Power Ice

Groudon
Ability: Drought
EVs: 252 HP / 252 Atk / 4 Def
Adamant Nature
- Earthquake

Kyogre
Ability: Drizzle
EVs: 252 HP / 252 SpA / 4 SpD
Modest Nature
- Surf

Tyranitar
Ability: Sand Stream
EVs: 252 HP / 252 Atk / 4 Def
Adamant Nature
- Crunch

Gengar
Ability: Levitate
EVs: 252 SpA / 4 SpD / 252 Spe
Timid Nature
- Shadow Ball

Gyarados
Ability: Intimidate
EVs: 252 Atk / 4 Def / 252 Spe
Adamant Nature
- Waterfall

Dragonite
Ability: Inner Focus
EVs: 252 Atk / 4 Def / 252 Spe
Adamant Nature
- Dragon Claw

Blissey
Ability: Natural Cure
EVs: 252 HP / 252 Def / 4 SpD
Bold Nature
- Soft-Boiled

Magikarp
Ability: Swift Swim
EVs: 252 Atk / 4 Def / 252 Spe
Jolly Nature
- Splash
        `.trim());

        if (!team) {
            return this.errorReply('Unable to create test team.');
        }

        try {
            const validated = validateDraftTeam(Teams.pack(team));

            this.sendReply(
                'Draft validation passed!\n' +
                'Pokémon validated: ' + validated.length + '\n' +
                'Legendary Pokémon allowed.\n' +
                'Restricted Pokémon limit removed.\n' +
                'No tournament data saved.'
            );
        } catch (error) {
            return this.errorReply(
                error instanceof Error ? error.message :
                'Draft validation failed.'
            );
        }
    },
	    pgdrafthealth(target, room, user) {
        this.checkCan('lockdown');

        const format = Dex.formats.get('gen4pokeguysdraft');

        if (!format.exists) {
            return this.errorReply('Draft format not found.');
        }

        const rules = Dex.formats.getRuleTable(format);

        this.sendReply(
            'PokeGuys Draft format loaded successfully!\n' +
            'Generation: ' + format.mod + '\n' +
            'Minimum team size: ' + rules.minTeamSize + '\n' +
            'Maximum team size: ' + rules.maxTeamSize + '\n' +
            'Selected team size: ' + rules.pickedTeamSize
        );
    },
	    async pgdraftcheck(target, room, user, connection) {
        if (!connection.openPages?.has(PAGE)) {
            return this.errorReply('Open the Draft Tournament page first.');
        }

        const html = await loadDraft(user, connection, target.trim());

        if (html && connection.user === user &&
            connection.openPages?.has(PAGE)) {
            connection.send('>view-' + PAGE + '\n|pagehtml|' + html);
        }
    },
    async pgdraftrefresh(target, room, user, connection) {
        if (!connection.openPages?.has(PAGE)) return this.errorReply('Open /join view-pokeguysdraft first.');
        const html = await loadDraft(user, connection);
        if (html && connection.user === user && connection.openPages?.has(PAGE)) {
            connection.send('>view-' + PAGE + '\n|title|' + title + '\n|pagehtml|' + html);
        }
    },
};

export const handlers = {
    onRoomClose(id: string, user: User, connection: Connection, page: boolean) {
        if (page && id.replace(/^view-/, '') === PAGE) requests.delete(connection);
    },
    onRename(user: User, oldID: ID, newID: ID) {
        if (oldID === newID) return;
        for (const connection of user.connections) {
            requests.delete(connection);
            if (connection.openPages?.has(PAGE)) {
                connection.send('>view-' + PAGE + '\n|pagehtml|' + frame('<p>Account changed. Reopen this page.</p>'));
            }
        }
    },
};
