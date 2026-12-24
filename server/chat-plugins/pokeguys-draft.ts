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
type PgBoardGame = {
    player1: string | null;
    player2: string | null;
    winner: string | null;
    score: [number, number] | null;
    status: string;
    key?: string;
};

type PgBoard = {
    season: number;
    status: string;
    regularDone: number;
    playoffDone: number;
    standings: {
        id: string; rank: number; wins: number; losses: number;
        ko: number; lost: number; diff: number; seed: number | null;
    }[];
    fixtures: PgBoardGame[];
    playoffs: PgBoardGame[];
    places: string[];
};

async function pgDraftBoard(actorId: string): Promise<string> {
    const wrap = (body: string) =>
        '<div class="pad" style="max-width:800px;margin:auto;padding:0 16px 16px">' +
        '<div class="infobox" style="padding:14px"><h2 style="margin-top:0">Season 1 dashboard</h2>' +
        body + '</div></div>';

    try {
        const url = process.env.POKEGUYS_AUCTION_API_URL?.trim();
        const secret = process.env.POKEGUYS_AUCTION_API_SECRET?.trim();

        if (!url || !secret || !actorId) {
            throw new Error('Missing configuration');
        }

        const response = await fetch(url, {
            method: 'POST',
            headers: {'Content-Type': 'application/json'},
            body: JSON.stringify({
                action: 'draft_dashboard',
                season: SEASON,
                actorId,
                secret
            }),
            signal: AbortSignal.timeout(12000),
        });

        if (!response.ok) throw new Error('Dashboard request failed');

        const data = await response.json() as {
            ok: boolean;
            board?: PgBoard;
        };

        const board = data.board;

        if (data.ok !== true || !board || board.season !== SEASON ||
            /test999[a-f]|D999-|sim999-/i.test(JSON.stringify(board))) {
            throw new Error('Unexpected dashboard');
        }

        return wrap(pgRenderBoard(board, actorId));
    } catch {
        return wrap(
            '<p>Standings and fixtures are temporarily unavailable. Use Refresh to try again.</p>'
        );
    }
}

function pgRenderBoard(b: PgBoard, actor: string): string {
    const count = (n: number, max: number) => {
        if (!Number.isInteger(n) || n < 0 || n > max) {
            throw new Error('Invalid total');
        }
        return String(n);
    };

    const coach = (id: string | null) => {
        if (id === null) return 'TBD';

        if (typeof id !== 'string' || !/^[a-z0-9]{1,60}$/.test(id)) {
            throw new Error('Invalid coach');
        }

        return id === actor
            ? '<strong>' + escapeText(id) + ' (you)</strong>'
            : escapeText(id);
    };

    const table = (head: string[], rows: string[][]) =>
        '<div style="overflow-x:auto">' +
        '<table style="width:100%;text-align:left;border-spacing:5px">' +
        '<thead><tr>' +
        head.map(label => '<th>' + label + '</th>').join('') +
        '</tr></thead><tbody>' +
        rows.map(row =>
            '<tr>' + row.map(v => '<td>' + v + '</td>').join('') + '</tr>'
        ).join('') +
        '</tbody></table></div>';

    const labels = new Map([
        ['QF1', 'Quarterfinal 1'],
        ['QF2', 'Quarterfinal 2'],
        ['FIFTH', '5th place'],
        ['SF1', 'Semifinal 1'],
        ['SF2', 'Semifinal 2'],
        ['THIRD', '3rd place'],
        ['FINAL', 'Championship'],
    ]);

    const states = new Map([
        ['AVAILABLE', 'Available'],
        ['IN_PROGRESS', 'In progress'],
        ['WAITING', 'Waiting']
    ]);

    function game(g: PgBoardGame): string[] {
        const line = coach(g.player1) + ' vs ' + coach(g.player2);

        if (g.status === 'COMPLETED' && g.score && g.winner) {
            return [
                line,
                count(g.score[0], 6) + '–' +
                count(g.score[1], 6) + ' · ' +
                coach(g.winner) + ' won'
            ];
        }

        const label = states.get(g.status);

        if (!label) throw new Error('Invalid fixture status');

        return [line, label];
    }

    if (![b.standings, b.fixtures, b.playoffs, b.places]
        .every(x => Array.isArray(x))) {
        throw new Error('Invalid dashboard lists');
    }

    let html =
        '<p><strong>Regular season</strong> ' +
        count(b.regularDone, 15) + '/15 · ' +
        '<strong>Playoffs</strong> ' +
        count(b.playoffDone, 7) + '/7</p>';

    if (b.status === 'NO_FIXTURES') {
        return html +
            '<p>No fixtures yet. When the season starts, you can play your five opponents in any order.</p>' +
            '<p>The top two seeds get a bye. All seven playoff matches, including the 3rd and 5th place games, are best of one.</p>';
    }

    if (b.standings.length !== 6 || b.fixtures.length !== 15 ||
        (b.playoffs.length !== 0 && b.playoffs.length !== 7)) {
        throw new Error('Unexpected fixture count');
    }

    if (b.status === 'COMPLETE') {
        if (b.places.length !== 6 ||
            b.playoffDone !== 7 ||
            b.regularDone !== 15) {
            throw new Error('Missing results');
        }

        html += '<h3>Final places</h3><ol>' +
            b.places.map(id =>
                '<li>' + coach(id) + '</li>'
            ).join('') + '</ol>';
    }

    if (b.status === 'TIEBREAKER_REQUIRED') {
        html += '<p>A tiebreaker is needed before playoff seeding.</p>';
    }

    const mine = [...b.fixtures, ...b.playoffs].filter(g =>
        g.status !== 'COMPLETED' &&
        (g.player1 === actor || g.player2 === actor)
    );

    if (mine.length) {
        html += '<h3>Your remaining matches</h3>' +
            table(['Match', 'Status'], mine.map(game));
    }

    html += '<h3>Regular-season standings</h3>' +
        table(
            ['#', 'Coach', 'W–L', 'KOs', 'Lost', '+/−', 'Seed'],
            b.standings.map(p => [
                count(p.rank, 6),
                coach(p.id),
                count(p.wins, 5) + '–' + count(p.losses, 5),
                count(p.ko, 30),
                count(p.lost, 30),
                (p.diff < 0 ? '−' : p.diff > 0 ? '+' : '') +
                    count(Math.abs(p.diff), 30),
                p.seed === null ? '—' : count(p.seed, 6),
            ])
        );

    html += '<h3>Playoffs</h3>';

    if (!b.playoffs.length) {
        html += '<p>Matchups will appear once the playoff bracket is generated.</p>';
    } else {
        const games: string[][] = [];

        for (const [key, label] of labels) {
            const match = b.playoffs.find(g => g.key === key);

            if (!match) throw new Error('Missing playoff match');

            games.push([label, ...game(match)]);
        }

        html += table(['Stage', 'Match', 'Result'], games);
    }

    return html +
        '<h3>Regular-season fixtures</h3>' +
        table(['Match', 'Result'], b.fixtures.map(game));
}
