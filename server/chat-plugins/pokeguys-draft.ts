import { TeamValidator } from '../../sim/team-validator';
import { Teams } from '../../sim/teams';
// PokeGuys Draft | Full server plugin | Step 25W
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
        '<p>' + refresh + ' ' + auction + ' ' + catalogue + ' <button class="button" name="send" value="/pgdraftarchive">Tournament history</button> <button class="button" name="send" value="/pgdraftlivestats">Live stats</button></p>' +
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

async function loadDraft(user: User, connection: Connection, preview?: string, expandingAdmin = false) {
    const ticket = {};
    requests.set(connection, ticket);
    const actorId = user.id;
    if (!user.named || !user.registered || connection.user !== user) {
        return frame('<p>Sign in to PokeGuys, then reopen this page.</p>');
    }
    if (pgInviteCurrent(actorId)?.practice) return pgPracticePage(actorId);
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
            html = frame('<p>This account isn’t a Season 1 coach. You can still accept a practice invitation.</p>' +
                '<p>Stay signed in. After the organizer sends the invitation, click Refresh.</p>' + refresh + ' ' + catalogue);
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
    if (pgInviteCurrent(actorId)?.practice) return pgPracticePage(actorId);
    return !expandingAdmin && pgAdminAllowed(user, actorId, connection) ? html + pgAdminBox() : html;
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

        if (pgInviteCurrent(user.id)?.practice) {
            return this.errorReply('Practice only. Use Check Battle Team. No registration saved.');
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

        if (pgAdminAllowed(user, actorId, connection)) html += pgAdminBox();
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
    id: string;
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
        if (!url || !secret || !actorId) throw new Error('Missing configuration');
        const response = await fetch(url, {
            method: 'POST', headers: {'Content-Type': 'application/json'},
            body: JSON.stringify({action: 'draft_dashboard', season: SEASON, actorId, secret}),
            signal: AbortSignal.timeout(12000),
        });
        if (!response.ok) throw new Error('Dashboard request failed');
        const data = await response.json() as {ok: boolean; board?: PgBoard};
        const board = data.board;
        if (data.ok !== true || !board || board.season !== SEASON ||
            /test999[a-f]|D999-|sim999-/i.test(JSON.stringify(board))) {
            throw new Error('Unexpected dashboard');
        }
        return wrap(pgRenderBoard(board, actorId));
    } catch {
        return wrap('<p>Standings and fixtures are temporarily unavailable. Use Refresh to try again.</p>');
    }
}

function pgRenderBoard(b: PgBoard, actor: string): string {
    const count = (n: number, max: number) => {
        if (!Number.isInteger(n) || n < 0 || n > max) throw new Error('Invalid total');
        return String(n);
    };
    const coach = (id: string | null) => {
        if (id === null) return 'TBD';
        if (typeof id !== 'string' || !/^[a-z0-9]{1,60}$/.test(id)) throw new Error('Invalid coach');
        return id === actor ? '<strong>' + escapeText(id) + ' (you)</strong>' : escapeText(id);
    };
    const table = (head: string[], rows: string[][]) =>
        '<div style="overflow-x:auto"><table style="width:100%;text-align:left;border-spacing:5px">' +
        '<thead><tr>' + head.map(label => '<th>' + label + '</th>').join('') + '</tr></thead><tbody>' +
        rows.map(row => '<tr>' + row.map(v => '<td>' + v + '</td>').join('') + '</tr>').join('') +
        '</tbody></table></div>';
    const labels = new Map([
        ['QF1', 'Quarterfinal 1'], ['QF2', 'Quarterfinal 2'], ['FIFTH', '5th place'],
        ['SF1', 'Semifinal 1'], ['SF2', 'Semifinal 2'], ['THIRD', '3rd place'], ['FINAL', 'Championship'],
    ]);
    const states = new Map([['AVAILABLE', 'Available'], ['IN_PROGRESS', 'In progress'], ['WAITING', 'Waiting']]);
    function game(g: PgBoardGame): string[] {
        const line = coach(g.player1) + ' vs ' + coach(g.player2);
        if (g.status === 'COMPLETED' && g.score && g.winner) {
            return [line, count(g.score[0], 6) + '–' + count(g.score[1], 6) + ' · ' + coach(g.winner) + ' won'];
        }
        const label = states.get(g.status);
        if (!label) throw new Error('Invalid fixture status');
        return [line, label];
    }
    if (![b.standings, b.fixtures, b.playoffs, b.places].every(x => Array.isArray(x))) {
        throw new Error('Invalid dashboard lists');
    }
    let html = '<p><strong>Regular season</strong> ' + count(b.regularDone, 15) + '/15 · ' +
        '<strong>Playoffs</strong> ' + count(b.playoffDone, 7) + '/7</p>';
    if (b.status === 'NO_FIXTURES') {
        return html + '<p>' + pgInviteButton('check', 'Check challenge access') + '</p>' +
            '<p>No fixtures yet. When the season starts, you can play your five opponents in any order.</p>' +
            '<p>The top two seeds get a bye. All seven playoff matches, including the 3rd and 5th place games, are best of one.</p>';
    }
    if (b.standings.length !== 6 || b.fixtures.length !== 15 ||
        (b.playoffs.length !== 0 && b.playoffs.length !== 7)) throw new Error('Unexpected fixture count');
    if (b.status === 'COMPLETE') {
        if (b.places.length !== 6 || b.playoffDone !== 7 || b.regularDone !== 15) throw new Error('Missing results');
        html += '<h3>Final places</h3><ol>' + b.places.map(id => '<li>' + coach(id) + '</li>').join('') + '</ol>';
    }
    if (b.status === 'TIEBREAKER_REQUIRED') html += '<p>A tiebreaker is needed before playoff seeding.</p>';
    const mine = [...b.fixtures, ...b.playoffs].filter(g => g.status !== 'COMPLETED' &&
        (g.player1 === actor || g.player2 === actor));
    html += pgInviteControls(actor);
    if (mine.length) {
        html += '<h3>Your remaining matches</h3><p>Check both teams privately, then refresh. Both coaches must confirm Ready to start.</p>' +
            table(['Match', 'Status', 'Action'], mine.map(g => [...game(g), pgInviteAction(b, g, actor)]));
    }
    html += '<h3>Regular-season standings</h3>' +
        table(['#', 'Coach', 'W–L', 'KOs', 'Lost', '+/−', 'Seed'], b.standings.map(p => [
            count(p.rank, 6), coach(p.id), count(p.wins, 5) + '–' + count(p.losses, 5),
            count(p.ko, 30), count(p.lost, 30), (p.diff < 0 ? '−' : p.diff > 0 ? '+' : '') +
            count(Math.abs(p.diff), 30), p.seed === null ? '—' : count(p.seed, 6),
        ]));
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
    return html + '<h3>Regular-season fixtures</h3>' + table(['Match', 'Result'], b.fixtures.map(game));
}

// Step 24P. Invitation state is private to this server process.
// Official starts require both Ready confirmations. Results are handled separately.
type DraftInvitation = {
    practice?: boolean;
    from: string; to: string; sender: User; recipient: User;
    packed?: Map<string, string>; ready?: Set<string>; starting?: boolean;
    selections?: Map<string, ReturnType<typeof validateDraftTeam>>;
    match: string; token: string; until: number; checking: boolean;
};
const pgInvites = new Map<string, DraftInvitation>();
const pgLookingUp = new Set<string>();
const pgLastRequest = new WeakMap<User, number>();
let pgInviteNumber = 0;

function pgInviteOnline(user: User, id: string) {
    return user.id === id && user.connected && user.named && user.registered && Users.getExact(id) === user;
}

function pgInviteDrop(inv: DraftInvitation) {
    inv.selections?.clear();
    inv.packed?.clear();
    inv.ready?.clear();
    for (const id of [inv.from, inv.to]) {
        if (pgInvites.get(id) === inv) pgInvites.delete(id);
    }
}

function pgInviteCurrent(id: string) {
    const inv = pgInvites.get(id);
    if (inv && (Date.now() >= inv.until || !pgInviteOnline(inv.sender, inv.from) ||
        !pgInviteOnline(inv.recipient, inv.to))) {
        pgInviteDrop(inv);
        return undefined;
    }
    return inv;
}

function pgInviteButton(action: string, label: string) {
    return '<button class="button" name="send" value="/pgdraftinvite ' +
        escapeText(action) + '">' + escapeText(label) + '</button>';
}

function pgInviteControls(actor: string) {
    const inv = pgInviteCurrent(actor);
    if (!inv) return '';
    if (inv.practice) {
        const other = actor === inv.from ? inv.to : inv.from;
        const status = inv.ready ? (inv.ready.has(actor) ? 'Waiting for your opponent.' :
            pgInviteButton('ready ' + inv.token, 'Ready for practice')) :
            (inv.selections?.has(actor) ? 'Team checked. Waiting for the other player.' : 'Choose nine below.');
        return '<p>Practice with <strong>' + escapeText(other) + '</strong>. ' + status + ' ' +
            pgInviteButton('leave ' + inv.token, 'Cancel practice') + '</p>';
    }
    if (inv.selections) {
        const other = actor === inv.from ? inv.to : inv.from;
        if (inv.starting) return '<p>Starting official battle…</p>';
        if (inv.ready) {
            return '<p>Verified for ' + escapeText(inv.match) + ' against ' + escapeText(other) +
                '. Both confirmations start the official match. ' +
                (inv.ready.has(actor) ? 'Waiting for your opponent.' :
                    pgInviteButton('ready ' + inv.token, 'Ready for official battle')) + ' ' +
                pgInviteButton('leave ' + inv.token, 'Cancel') + '</p>';
        }
        const note = inv.checking ? 'Checking both teams…' : inv.selections.has(actor) ?
            'Team received. Waiting for the other coach.' : 'Choose nine below and click Check Battle Team.';
        return '<p>Private team check with <strong>' + escapeText(other) + '</strong> · ' +
            escapeText(inv.match) + '. ' + note + ' ' + pgInviteButton('leave ' + inv.token, 'Cancel team check') + '</p>';
    }
    if (inv.from === actor) {
        return '<p>Waiting for ' + escapeText(inv.to) + '. ' +
            pgInviteButton('cancel ' + inv.token, 'Cancel challenge') + '</p>';
    }
    return '<p>Invitation from <strong>' + escapeText(inv.from) + '</strong>. ' +
        pgInviteButton('accept ' + inv.token, 'Accept') + ' ' +
        pgInviteButton('decline ' + inv.token, 'Decline') + '</p>';
}

function pgInviteAction(b: PgBoard, g: PgBoardGame, actor: string) {
    if (g.status !== 'AVAILABLE' || !g.player1 || !g.player2 ||
        (g.player1 !== actor && g.player2 !== actor) ||
        typeof g.id !== 'string' || !/^D1-[a-zA-Z0-9_-]{1,150}$/.test(g.id)) return '';
    if (!(b.status === 'REGULAR' && b.fixtures.includes(g)) &&
        !(b.status === 'PLAYOFFS' && b.playoffs.includes(g))) return '';
    const opponent = actor === g.player1 ? g.player2 : g.player1;
    if (pgInviteCurrent(actor)) return '';
    if ([...b.fixtures, ...b.playoffs].some(x => x.status === 'IN_PROGRESS' &&
        [x.player1, x.player2].some(p => p === actor || p === opponent))) return 'Busy';
    const other = Users.getExact(opponent);
    if (!other || !pgInviteOnline(other, opponent)) return 'Offline';
    return pgInviteButton('send ' + g.id, 'Challenge');
}

type PgInvitationCheck = {
    ok: boolean; reason?: string; season?: number; matchId?: string; opponent?: string; teamsVerified?: boolean;
};
async function pgInviteCheck(actorId: string, matchId: string, teams?: {
    opponent?: string; firstTeam?: ReturnType<typeof validateDraftTeam>; secondTeam?: ReturnType<typeof validateDraftTeam>;
}): Promise<PgInvitationCheck> {
    const url = process.env.POKEGUYS_AUCTION_API_URL?.trim();
    const secret = process.env.POKEGUYS_AUCTION_API_SECRET?.trim();
    if (!url || !secret) throw new Error('No API configuration');
    const response = await fetch(url, {
        method: 'POST', headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({action: teams ? 'draft_team_check' : 'draft_challenge_check', ...teams, season: SEASON, actorId, matchId, secret}),
        signal: AbortSignal.timeout(20000),
    });
    if (!response.ok) throw new Error('Request failed');
    const result = await response.json() as PgInvitationCheck;
    if (result?.ok === false && typeof result.reason === 'string') return result;
    if (result?.ok !== true || result.season !== SEASON || result.matchId !== matchId ||
        typeof result.opponent !== 'string' || !/^[a-z0-9]{1,60}$/.test(result.opponent) ||
        result.opponent === actorId || /^test999[a-f]$/.test(result.opponent)) {
        throw new Error('Unexpected challenge response');
    }
    return result;
}

async function pgInviteRefresh(user: User, connection: Connection) {
    const id = user.id;
    if (connection.user !== user || !connection.openPages?.has(PAGE) || !pgInviteOnline(user, id)) return;
    const html = await loadDraft(user, connection);
    if (html && connection.user === user && connection.openPages?.has(PAGE) && pgInviteOnline(user, id)) {
        connection.send('>view-' + PAGE + '\n|title|' + title + '\n|pagehtml|' + html);
    }
}

function pgRoomFormat() {
    const format = Dex.formats.get('gen4pokeguysdraft');
    const rules = Dex.formats.getRuleTable(format);
    if (!format.exists || format.mod !== 'gen4' || format.gameType !== 'singles' ||
        rules.minTeamSize !== 9 || rules.maxTeamSize !== 9 || rules.pickedTeamSize !== 6 ||
        rules.valueRules.has('bestof') || typeof Rooms.global.prepBattleRoom !== 'function' ||
        typeof Rooms.createBattle !== 'function') throw new Error('Draft format unavailable');
    return format.id;
}

async function pgRoomAPI(action: string, data: Record<string, unknown>) {
    const url = process.env.POKEGUYS_AUCTION_API_URL?.trim();
    const secret = process.env.POKEGUYS_AUCTION_API_SECRET?.trim();
    if (!url || !secret) throw new Error('Configuration unavailable');
    const res = await fetch(url, {
        method: 'POST', headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({...data, action, season: SEASON, secret}),
        signal: AbortSignal.timeout(25000),
    });
    if (!res.ok) throw new Error('Request failed');
    return await res.json() as Record<string, unknown>;
}

function pgRoomNotify(inv: DraftInvitation, message: string) {
    if (pgInviteOnline(inv.sender, inv.from)) inv.sender.popup(message);
    if (pgInviteOnline(inv.recipient, inv.to)) inv.recipient.popup(message);
}

async function pgStartOfficial(inv: DraftInvitation) {
    if (inv.practice) return;
    const finish = (message: string) => {
        pgInviteDrop(inv);
        pgRoomNotify(inv, message);
    };
    const available = () => pgInviteCurrent(inv.from) === inv && pgInviteCurrent(inv.to) === inv &&
        !Rooms.global.lockdown && !inv.sender.battleSettings.special && !inv.recipient.battleSettings.special;
    const left = inv.packed?.get(inv.from);
    const right = inv.packed?.get(inv.to);
    if (!left || !right || !available() || !inv.ready?.has(inv.from) || !inv.ready.has(inv.to)) {
        return finish('Draft start cancelled before reservation. Refresh and challenge again.');
    }
    let review = 'Could not prepare the Draft battle. Refresh and challenge again.';
    try {
        const format = pgRoomFormat();
        const firstTeam = validateDraftTeam(left);
        const secondTeam = validateDraftTeam(right);
        const roomid = Rooms.global.prepBattleRoom(format);
        if (!/^battle-gen4pokeguysdraft-[0-9]+$/.test(roomid) || Rooms.rooms.has(roomid)) {
            return finish('Cannot allocate a new Draft room. Contact the organizer.');
        }
        const ids = {matchId: inv.match, battleId: roomid};
        review = 'Start needs organizer review. Do not retry. Match ' + inv.match + ' / ' + roomid;
        const saved = await pgRoomAPI('draft_reserve', {
            ...ids, actorId: inv.from, opponent: inv.to, firstTeam, secondTeam,
        });
        if (saved.ok !== true || saved.reserved !== true || saved.season !== SEASON ||
            saved.matchId !== inv.match || saved.battleId !== roomid || typeof saved.ticket !== 'string' ||
            !/^[a-f0-9-]{36}$/i.test(saved.ticket)) return finish(review);
        const release = async () => {
            const result = await pgRoomAPI('draft_start_failed', {
                ...ids, ticket: saved.ticket, outcome: 'CONFIRMED_NOT_STARTED',
            });
            finish(result.ok === true && result.released === true && result.matchId === inv.match &&
                result.battleId === roomid ? 'Battle did not start. Fixture reopened. Refresh to challenge again.' : review);
        };
        if (Rooms.rooms.has(roomid)) return finish(review);
        if (!available()) return await release();
        const battleRoom = Rooms.createBattle({
            format, roomid, rated: 0, allowRenames: false,
            players: [{user: inv.sender, team: left}, {user: inv.recipient, team: right}],
        });
        if (battleRoom === null && !Rooms.rooms.has(roomid)) return await release();
        if (!battleRoom?.battle || battleRoom.roomid !== roomid) return finish(review);
        pgTrackRoom(battleRoom.battle, inv, roomid);
        pgInviteDrop(inv);
    } catch {
        // Unknown outcomes require review. Never retry automatically or release an uncertain start.
        finish(review);
    }
}

const pgInvitationCommands: Chat.ChatCommands = {
    async pgdraftroomhealth(target, room, user) {
        this.checkCan('lockdown');
        try {
            pgRoomFormat();
            const probe = await pgRoomAPI('draft_start_probe', {actorId: user.id});
            if (probe.ok !== true || probe.version !== '24P' || probe.closed !== true) {
                return this.errorReply('Check the 24P API deployment and Season 1 phase.');
            }
            this.sendReply('Draft room checks passed. Gen 4, bring 9, pick 6. API 24P connected. Phase closed. No reservation or room created.');
        } catch {
            this.errorReply('Check the Draft format, room functions and API configuration.');
        }
    },
    async pgdraftbattlecheck(target, room, user, connection) {
        const actor = user.id;
        if (connection.user !== user || !connection.openPages?.has(PAGE) || !pgInviteOnline(user, actor)) return;
        const reply = (msg: string) => connection.send('|popup|' + msg);
        const inv = pgInviteCurrent(actor);
        const split = target.indexOf(' ');
        if (!inv?.selections || split < 1 || target.slice(0, split) !== inv.token || target.length > 60100) {
            return reply('Team check unavailable. Refresh the Draft page.');
        }
        if (inv.checking || inv.selections.has(actor)) return reply('Team already received.');
        if (Date.now() - (pgLastRequest.get(user) || 0) < 1000) return reply('Please wait a second and try again.');
        pgLastRequest.set(user, Date.now());
        try {
            const packed = decodeURIComponent(target.slice(split + 1));
            const team = Teams.unpack(packed);
            if (!team || team.length !== 9 || !inv.packed) throw new Error('Invalid team');
            const problems = new TeamValidator('gen4pokeguysdraft').validateTeam(team);
            if (problems?.length) throw new Error('Invalid team');
            const canonical = Teams.pack(team);
            inv.selections.set(actor, validateDraftTeam(canonical));
            inv.packed.set(actor, canonical);
        } catch {
            return reply('Select nine legal Gen 4 Draft Pokémon and check your held items.');
        }
        const firstTeam = inv.selections.get(inv.from);
        const secondTeam = inv.selections.get(inv.to);
        if (!firstTeam || !secondTeam) return reply('Team received privately. Waiting for the other coach.');
        if (inv.practice) {
            inv.ready = new Set<string>();
            inv.token = Date.now().toString(36) + '-' + (++pgInviteNumber).toString(36);
            inv.until = Date.now() + 180000;
            setTimeout(() => pgInviteDrop(inv), 180000);
            pgPushPractice(inv);
            return pgRoomNotify(inv, 'Practice teams accepted. Refresh Draft Tournament and click Ready for practice within three minutes.');
        }
        inv.checking = true;
        let message = 'Team check unavailable. Refresh and challenge again.';
        try {
            const result = await pgInviteCheck(inv.from, inv.match, {opponent: inv.to, firstTeam, secondTeam});
            if (result.ok && result.teamsVerified === true && result.opponent === inv.to) {
                if (pgInviteCurrent(actor) !== inv) return;
                inv.checking = false;
                inv.ready = new Set<string>();
                inv.token = Date.now().toString(36) + '-' + (++pgInviteNumber).toString(36);
                inv.until = Date.now() + 120000;
                setTimeout(() => { if (!inv.starting) pgInviteDrop(inv); }, 120000);
                return pgRoomNotify(inv, 'Both registered teams verified. Refresh Draft Tournament and click Ready for official battle within two minutes.');
            } else {
                message = 'Team or fixture verification failed. Check your registered sets and challenge again.';
            }
        } catch {
            // Never echo upstream errors or packed teams.
        }
        if (pgInviteCurrent(actor) !== inv) return;
        pgInviteDrop(inv);
        inv.sender.popup(message);
        inv.recipient.popup(message);
    },
    async pgdraftinvite(target, room, user, connection) {
        const actor = user.id;
        const active = () => connection.user === user && connection.openPages?.has(PAGE) &&
            pgInviteOnline(user, actor);
        if (!active()) return this.errorReply('Sign in and open the Draft Tournament page first.');
        const [verb, arg, extra] = target.trim().split(/\s+/);
        if (extra || !['ready', 'teamcheck', 'leave', 'check', 'send', 'accept', 'decline', 'cancel'].includes(verb)) {
            return this.errorReply('Refresh the Draft Tournament page.');
        }
        const inv = pgInviteCurrent(actor);
        const reply = (message: string) => {
            if (active()) connection.send('|popup|' + message);
        };
        if (inv?.starting) return reply('Official start already in progress.');
        if (verb === 'ready') {
            if (!inv?.ready || inv.token !== arg || inv.checking || inv.ready.has(actor)) {
                return reply('Refresh to check your current match.');
            }
            inv.ready.add(actor);
            if (inv.ready.size < 2) return reply('Ready confirmed. Waiting for the other coach.');
            inv.starting = true;
            inv.until = Date.now() + 60000;
            if (inv.practice) return pgPracticeStart(inv);
            return pgStartOfficial(inv);
        }
        if (verb === 'leave') {
            if (!inv?.selections || inv.token !== arg) return reply('Refresh the Draft page.');
            pgInviteDrop(inv);
            inv.sender.popup('Private team check cancelled.');
            inv.recipient.popup('Private team check cancelled.');
            return pgInviteRefresh(user, connection);
        }
        if (inv?.selections && verb !== 'teamcheck') return reply('Refresh the Draft page.');
        if (verb === 'decline' || verb === 'cancel') {
            if (!inv || inv.token !== arg || (verb === 'cancel' ? inv.from : inv.to) !== actor) {
                return reply('That invitation is no longer available. Refresh the page.');
            }
            pgInviteDrop(inv);
            const message = verb === 'cancel' ? 'Draft invitation cancelled.' : 'Draft invitation declined.';
            inv.sender.popup(message);
            inv.recipient.popup(message);
            return pgInviteRefresh(user, connection);
        }
        if (verb === 'accept' && (!inv || inv.to !== actor || inv.token !== arg || inv.checking)) {
            return reply('This invitation is unavailable or already being checked.');
        }
        if (verb === 'send' && (inv || !arg || !/^D1-[a-zA-Z0-9_-]{1,150}$/.test(arg))) {
            return reply('Check your pending invitation or refresh your fixtures.');
        }
        if (pgLookingUp.has(actor) || Date.now() - (pgLastRequest.get(user) || 0) < 2500) {
            return reply('Please wait a moment before trying again.');
        }
        pgLastRequest.set(user, Date.now());
        pgLookingUp.add(actor);
        try {
            if (verb === 'teamcheck') {
                const probe = await pgInviteCheck(actor, 'D1-probe', {});
                return reply(!probe.ok && probe.reason === 'PHASE' ?
                    'Team API connected. Team selection is closed in this phase. No team sent.' :
                    'Accept a challenge and refresh the Draft page first. No team sent.');
            }
            if (verb === 'check') {
                const probe = await pgInviteCheck(actor, 'D1-probe');
                return reply(probe.ok === false && probe.reason === 'PHASE' ?
                    'Challenge API connected. Challenges are closed in this phase. No invitation sent.' :
                    'Challenge check did not confirm a closed phase. No invitation sent.');
            }
            if (verb === 'accept' && inv) {
                inv.checking = true;
                const verified = await pgInviteCheck(actor, inv.match);
                if (!active() || pgInviteCurrent(actor) !== inv) return;
                const eligible = verified.ok && verified.opponent === inv.from;
                if (eligible) {
                    inv.selections = new Map();
                    inv.packed = new Map();
                    inv.token = Date.now().toString(36) + '-' + (++pgInviteNumber).toString(36);
                    inv.until = Date.now() + 180000;
                    setTimeout(() => { if (!inv.ready && !inv.starting) pgInviteDrop(inv); }, 180000);
                } else {
                    pgInviteDrop(inv);
                }
                const message = eligible ?
                    'Draft invitation accepted. Refresh Draft Tournament, select your nine and click Check Battle Team within three minutes. Refresh after verification to confirm Ready.' :
                    'The fixture is no longer eligible. Refresh the Draft Tournament page.';
                inv.sender.popup(message);
                inv.recipient.popup(message);
            } else if (verb === 'send') {
                const result = await pgInviteCheck(actor, arg);
                if (!active()) return;
                if (!result.ok || !result.opponent) {
                    return reply('Challenge unavailable. Refresh to check the fixture and registration status.');
                }
                const to = result.opponent;
                const recipient = Users.getExact(to);
                if (!recipient || !pgInviteOnline(recipient, to)) return reply('That coach is offline.');
                if (pgInviteCurrent(actor) || pgInviteCurrent(to)) return reply('One coach has a pending invitation.');
                const pending: DraftInvitation = {
                    from: actor, to, sender: user, recipient, match: arg,
                    token: Date.now().toString(36) + '-' + (++pgInviteNumber).toString(36),
                    until: Date.now() + 120000, checking: false,
                };
                pgInvites.set(actor, pending);
                pgInvites.set(to, pending);
                setTimeout(() => { if (!pending.selections) pgInviteDrop(pending); }, 120000);
                recipient.popup(actor + ' sent a Draft Tournament invitation. Open or refresh Draft Tournament to respond within two minutes. Both coaches must confirm Ready to start.');
                reply('Invitation sent to ' + to + '. It expires in two minutes.');
            }
        } catch {
            return reply('Could not verify this challenge. Check the API deployment and refresh.');
        } finally {
            if (inv && verb === 'accept') inv.checking = false;
            pgLookingUp.delete(actor);
        }
        await pgInviteRefresh(user, connection);
    },
};
Object.assign(commands, pgInvitationCommands);

// Step 24V. Only an object returned by our successful reservation and room start is eligible.
type PgOfficialBattle = import('../room-battle').RoomBattle;
type PgResultRef = {
    matchId: string; battleId: string; p1: string; p2: string;
    voluntaryLoser?: string;
};
type PgEndEvent = {
    matchId: string; battleId: string; p1: string; p2: string;
    format: string; winner: string; winnerLeft: number; type: 'FORFEIT' | 'NORMAL';
};
const pgPracticeRooms = new WeakMap<PgOfficialBattle, PgResultRef>();
const pgOfficialRooms = new WeakMap<PgOfficialBattle, PgResultRef>();
const pgReviewRooms = new Map<string, PgResultRef>();
const pgPendingResults = new Map<string, PgEndEvent>();

function pgTrackRoom(battle: PgOfficialBattle, inv: DraftInvitation, battleId: string) {
    const ref: PgResultRef = {matchId: inv.match, battleId, p1: inv.from, p2: inv.to};
    const original = battle.forfeitPlayer;
    // The standard /forfeit command and inactivity timer both set endType to forfeit.
    // Save only the explicit command's player ID. Keep Showdown's method behavior.
    battle.forfeitPlayer = function (this: PgOfficialBattle, player, message = '') {
        const ok = original.call(this, player, message);
        if (ok && message === ' forfeited.') ref.voluntaryLoser = player.id;
        return ok;
    };
    if (inv.practice) { pgPracticeRooms.set(battle, ref); pgPracticeClock.set(battle, Date.now()); }
    else { pgOfficialRooms.set(battle, ref); pgPracticeClock.set(battle, Date.now()); }
}

function pgResultEvent(
    ref: PgResultRef, format: string, roomid: string, players: string[], winner: string,
    endType: string, score: number[] | null
): PgEndEvent | null {
    if (format !== 'gen4pokeguysdraft' || roomid !== ref.battleId ||
        !/^battle-gen4pokeguysdraft-[0-9]+$/.test(roomid) || (ref.matchId !== 'Practice' && !/^D1-[a-zA-Z0-9_-]{1,150}$/.test(ref.matchId)) ||
        players.length !== 2 || players[0] !== ref.p1 || players[1] !== ref.p2 ||
        ref.p1 === ref.p2 || !players.includes(winner) || !Array.isArray(score) || score.length !== 2 ||
        !score.every(n => Number.isInteger(n) && n >= 0 && n <= 6)) return null;
    const win = winner === ref.p1 ? 0 : 1;
    if (score[win] < 1) return null;
    if (endType === 'forfeit') {
        if (ref.voluntaryLoser !== players[1 - win]) return null;
    } else if (endType !== 'normal' || ref.voluntaryLoser || score[1 - win] !== 0) {
        return null;
    }
    return {
        matchId: ref.matchId, battleId: ref.battleId, p1: ref.p1, p2: ref.p2, format,
        winner, winnerLeft: score[win], type: endType === 'forfeit' ? 'FORFEIT' : 'NORMAL',
    };
}

function pgResultNotice(ref: PgResultRef, message: string) {
    for (const id of [ref.p1, ref.p2]) {
        const coach = Users.getExact(id);
        if (coach && pgInviteOnline(coach, id)) coach.popup(message);
    }
}

const pgResultSending = new Set<string>();
async function pgSendResult(event: PgEndEvent) {
    const id = event.battleId;
    if (pgResultSending.has(id)) return false;
    pgResultSending.add(id);
    let saved = false;
    try {
        const result = await pgRoomAPI('draft_result', {...event});
        saved = result.ok === true && result.season === SEASON && result.matchId === event.matchId &&
            result.battleId === id && typeof result.alreadyRecorded === 'boolean';
    } catch {
        // An uncertain response can be reconciled by resending only the same immutable event.
    } finally {
        pgResultSending.delete(id);
    }
    if (saved) {
        pgPendingResults.delete(id);
        const stats = pgStatsQueue.get(id);
        if (stats) {
            stats.confirmed = true;
            void pgSendStats(id);
        }
        pgResultNotice(event, 'Draft result recorded. ' + event.winner + ' won 6–' +
            (6 - event.winnerLeft) + '. Refresh Draft Tournament for standings.');
    } else {
        pgPendingResults.set(id, event);
        console.warn('[Draft] Unconfirmed result', event.matchId, id, event.winner, event.type, event.winnerLeft);
        pgResultNotice(event, 'Result unconfirmed. Contact the organizer with ' + id + '. Do not replay the match.');
    }
    return saved;
}

function pgOfficialEnd(battle: PgOfficialBattle, winner: ID, players: ID[]) {
    const practice = pgPracticeRooms.get(battle);
    if (practice) {
        pgPracticeRooms.delete(battle);
        try { pgPracticeStatus = pgCheckPracticeLog(battle); }
        catch { pgPracticeStatus = 'Practice log unavailable.'; }
        return;
    }
    const ref = pgOfficialRooms.get(battle);
    if (!ref) return;
    pgOfficialRooms.delete(battle);
    const event = pgResultEvent(ref, battle.format, battle.roomid, players, winner, battle.endType, battle.score);
    if (!event) {
        pgReviewRooms.set(ref.battleId, ref);
        console.warn('[Draft] Review required', ref.matchId, ref.battleId, battle.endType);
        pgResultNotice(ref, 'Result requires organizer review. Keep the replay for ' + ref.battleId + '.');
        return;
    }
    try {
        if (!pgCaptureStats(battle, event)) console.warn('[Draft] Exact stats unavailable', event.battleId);
    } catch {
        console.warn('[Draft] Stats capture skipped', event.battleId);
    }
    void pgSendResult(Object.freeze(event));
}
Object.assign(handlers, {onBattleEnd: pgOfficialEnd});

const pgResultCommands: Chat.ChatCommands = {
    async pgdraftresulthealth(target, room, user) {
        this.checkCan('lockdown');
        try {
            const ref = {matchId: 'D1-probe', battleId: 'battle-gen4pokeguysdraft-1', p1: 'demoa', p2: 'demob'};
            const sample = (end: string, score: number[], loser?: string, fmt = 'gen4pokeguysdraft') =>
                pgResultEvent({...ref, voluntaryLoser: loser}, fmt, ref.battleId, [ref.p1, ref.p2], ref.p2, end, score);
            if (sample('normal', [0, 2])?.winnerLeft !== 2 ||
                sample('forfeit', [0, 3], ref.p1)?.type !== 'FORFEIT' ||
                sample('forfeit', [0, 3]) || sample('forced', [0, 2]) ||
                sample('normal', [0, 2], undefined, 'gen4pokeguyssingles')) {
                return this.errorReply('Local scoring checks failed.');
            }
            const probe = await pgRoomAPI('draft_result_probe', {actorId: user.id});
            if (probe.ok !== true || probe.version !== '24T' || probe.writer !== true) {
                return this.errorReply('Check the 24T deployment and Sheets service.');
            }
            this.sendReply('Draft scoring checks passed. API 24T connected. No result submitted.');
        } catch {
            this.errorReply('Result API unavailable. Check the deployment.');
        }
    },
    async pgdraftresultretry(target, room, user) {
        this.checkCan('lockdown');
        const id = target.trim();
        if (!id) return this.sendReply('Unconfirmed rooms this session: ' + (Array.from(pgPendingResults.keys()).join(', ') || 'none'));
        const event = pgPendingResults.get(id);
        if (!event || pgResultSending.has(id)) return this.errorReply('No pending result available for that room.');
        const saved = await pgSendResult(event);
        this.sendReply(saved ? 'Draft result confirmed.' : 'Still unconfirmed. Review the match before retrying.');
    },
};
Object.assign(commands, pgResultCommands);

// 24W. Practice is an admin invitation with no access to another player's registration.
// Practice uses the real format and the same score calculation, but no league API writes.
function pgPracticePage(actor: string) {
    return frame('<h2>Practice only</h2><p>No auction ownership or registration check. ' +
        'Use Check Battle Team below. Do not use Submit Draft Team.</p>' +
        refresh + pgInviteControls(actor) + '<div class="pokeguys-draft-picker"></div>');
}

function pgPracticeStart(inv: DraftInvitation) {
    try {
        const left = inv.packed?.get(inv.from);
        const right = inv.packed?.get(inv.to);
        if (!inv.practice || !left || !right || !inv.ready?.has(inv.from) || !inv.ready.has(inv.to) ||
            pgInviteCurrent(inv.from) !== inv || pgInviteCurrent(inv.to) !== inv ||
            Rooms.global.lockdown || inv.sender.battleSettings.special || inv.recipient.battleSettings.special) {
            return pgRoomNotify(inv, 'Practice cancelled. Check both accounts and challenge again.');
        }
        const format = pgRoomFormat();
        validateDraftTeam(left);
        validateDraftTeam(right);
        const roomid = Rooms.global.prepBattleRoom(format);
        if (!/^battle-gen4pokeguysdraft-[0-9]+$/.test(roomid) || Rooms.rooms.has(roomid)) {
            return pgRoomNotify(inv, 'Could not allocate a practice room.');
        }
        // The PokeGuys general battle-history hook excludes tournament challenge types.
        const practice = Rooms.createBattle({
            format, roomid, challengeType: 'tour', rated: 0, allowRenames: false,
            players: [{user: inv.sender, team: left}, {user: inv.recipient, team: right}],
        });
        if (!practice?.battle || practice.roomid !== roomid) {
            return pgRoomNotify(inv, 'Practice room unavailable. No tournament reservation made.');
        }
        pgTrackRoom(practice.battle, inv, roomid);
        practice.add('|message|Draft practice only. No league result will be recorded.').update();
    } catch {
        pgRoomNotify(inv, 'Check for an open practice room before trying again. No tournament reservation made.');
    } finally {
        pgInviteDrop(inv);
    }
}

function pgPushPractice(inv: DraftInvitation) {
    if (!inv.practice) return;
    for (const player of [inv.sender, inv.recipient]) {
        if (pgInviteCurrent(player.id) !== inv) continue;
        for (const conn of player.connections) {
            if (conn.user !== player || !conn.openPages?.has(PAGE)) continue;
            // Prevent earlier registration requests from replacing the practice picker.
            requests.delete(conn);
            conn.send('>view-' + PAGE + '\n|title|' + title + '\n|pagehtml|' + pgPracticePage(player.id));
        }
    }
}

const pgPracticeCommands: Chat.ChatCommands = {
    pgdraftpracticestatus(target, room, user, connection) {
        const inv = pgInviteCurrent(user.id);
        if (connection.user !== user || !inv?.practice) {
            return this.sendReply('No active practice invitation. Stay signed in and ask the organizer to invite you.');
        }
        if (!connection.openPages?.has(PAGE)) {
            return this.sendReply('Practice invitation active. Type /join view-pokeguysdraft in the lobby.');
        }
        pgPushPractice(inv);
        this.sendReply('Practice invitation active. Open your Draft Tournament tab.');
    },
    pgdraftpractice(target, room, user) {
        this.checkCan('lockdown');
        const from = user.id;
        const to = toID(target);
        const recipient = Users.getExact(to);
        if (!to || from === to || !recipient || !pgInviteOnline(recipient, to) || !pgInviteOnline(user, from)) {
            return this.errorReply('Use /pgdraftpractice with a different signed-in, registered online account.');
        }
        if (pgInviteCurrent(from) || pgInviteCurrent(to) || pgLookingUp.has(from) || pgLookingUp.has(to)) {
            return this.errorReply('A coach already has a challenge pending. Cancel or wait for it to expire.');
        }
        const inv: DraftInvitation = {
            from, to, sender: user, recipient, practice: true, match: 'Practice',
            until: Date.now() + 600000, checking: false, selections: new Map(), packed: new Map(),
            token: Date.now().toString(36) + '-' + (++pgInviteNumber).toString(36),
        };
        pgInvites.set(from, inv);
        pgInvites.set(to, inv);
        setTimeout(() => { if (!inv.ready) pgInviteDrop(inv); }, 600000);
        pgPushPractice(inv);
        pgRoomNotify(inv, 'Practice only. ' + from + ' vs ' + to +
            '. Open or refresh Draft Tournament. Select nine and click Check Battle Team within ten minutes. Both players must confirm Ready for practice.');
    },
};
Object.assign(commands, pgPracticeCommands);


// Step 25W. Check the live server session before fetching or displaying admin data.
function pgAdminAllowed(user: User, actor: string, connection: Connection) {
    return connection.user === user && pgInviteOnline(user, actor) && user.can('bypassall');
}
function pgAdminBox(body = '') {
    return '<div class="pad" style="max-width:800px;margin:auto;padding:0 16px 16px">' +
        '<div class="infobox" style="padding:14px"><h2 style="margin-top:0">Tournament administration</h2>' +
        '<button class="button" name="send" value="/pgdraftadmin">' +
        (body ? 'Refresh admin status' : 'View admin status') + '</button>' +
        ' <button class="button" name="send" value="/pgdraftarchive 999">Preview test archive</button>' +
        body + '</div></div>';
}
type PgAdminData = {
    ok: boolean; season: number; phase: string; submitted: number; started: boolean;
    coaches: {id: string; owned?: number; saved?: number; locked?: boolean; review?: boolean}[];
    resolutionVersion?: number; reviewVersion?: number;
    active: {matchId: string; first: string; second: string; battleId?: string | null}[];
    launchReady?: boolean; registrationBlock?: string; blockers: string[]; status: string; regularDone: number; playoffDone: number;
};
function pgMatchReview(data: PgAdminData) {
    if (data.reviewVersion !== 1) return '<p>Match review requires the updated Apps Script deployment.</p>';
    const resolve = (id: string) => data.resolutionVersion === 1 ? pgDecisionLink(id) : '';
    const items: string[] = [];
    const matched = new Set<string>();
    for (const game of data.active) {
        const id = game.battleId;
        const label = escapeText(game.matchId);
        if (!id || !/^battle-gen4pokeguysdraft-[0-9]+$/.test(id)) {
            items.push(label + ' · Check the battle ID and match record.');
            continue;
        }
        const room = label + ' · ' + escapeText(id);
        const event = pgPendingResults.get(id);
        const ref = event || pgReviewRooms.get(id);
        if (ref && (ref.matchId !== game.matchId ||
            !((ref.p1 === game.first && ref.p2 === game.second) ||
              (ref.p1 === game.second && ref.p2 === game.first)))) {
            items.push(room + ' · Coach or fixture mismatch. Review the replay.');
        } else if (pgResultSending.has(id)) {
            items.push(room + ' · Saving result. Refresh shortly.');
        } else if (event) {
            matched.add(id);
            items.push(room + ' · Unconfirmed result. ' + escapeText(event.winner) + ' won 6–' +
                (6 - event.winnerLeft) + ' (' + escapeText(event.type) + '). ' +
                '<button class="button" name="send" value="/pgdraftreviewretry ' + id +
                '">Retry original score</button>');
        } else if (ref) {
            items.push(room + ' · Outcome needs replay review. No automatic score.' + resolve(id));
        } else if (!Rooms.rooms.has(id as Parameters<typeof Rooms.rooms.has>[0])) {
            items.push(room + ' · Room unavailable. Refresh and check with both coaches before deciding on a replay.' + resolve(id));
        }
    }
    for (const [id, event] of pgPendingResults) {
        if (!matched.has(id) && !data.active.some(g => g.battleId === id)) {
            items.push(escapeText(event.matchId) + ' · ' + escapeText(id) +
                ' · Save unconfirmed without a matching active fixture. Check standings before taking action.');
        }
    }
    return '<h3>Match review</h3>' + (data.resolutionVersion === 1 ? '<p>Rematch and score controls are available for unresolved matches after the room closes.</p>' : '') + (items.length ? '<ul><li>' + items.join('</li><li>') +
        '</li></ul><p>Keep the replay. Do not replay an unconfirmed result.</p>' :
        '<p>No matches need review.</p>');
}
function pgAdminDetails(data: PgAdminData) {
    if (data.ok !== true || data.season !== SEASON) throw new Error('Admin status unavailable');
    const count = (n: number | undefined, max: number) => {
        if (typeof n !== 'number' || !Number.isInteger(n) || n < 0 || n > max) throw new Error('Invalid count');
        return String(n);
    };
    const rows = data.coaches.map(c => {
        const status = c.review ? 'Review needed' : c.saved === 9 ? (c.locked ? 'Locked' : 'Submitted') : 'Pending';
        return '<tr><td>' + escapeText(c.id) + '</td><td>' + (c.review ? '—' : count(c.owned, 9) + '/9') +
            '</td><td>' + status + '</td></tr>';
    }).join('');
    const games = data.active.map(g => '<li>' + escapeText(g.matchId) + ' · ' +
        escapeText(g.first) + ' vs ' + escapeText(g.second) + (g.battleId ? ' · ' + escapeText(g.battleId) : '') + '</li>').join('');
    const control = data.started || data.phase === 'REGISTRATION' ? '' :
        data.phase === 'AUCTION' && data.registrationBlock === '' ?
            '<p><button class="button" name="send" value="/pgdraftopenregistration">Open team registration</button></p>' :
            '<p><strong>Registration closed.</strong> ' +
            escapeText(data.registrationBlock || 'Refresh after the auction finishes.') + '</p>';
    const launch = data.started ? '<p>Schedule · ' + escapeText(data.status.replace(/_/g, ' ')) + '</p>' :
        '<h3>Launch checklist</h3>' + (data.blockers.length ?
            '<ul>' + data.blockers.map(b => '<li>' + escapeText(b) + '</li>').join('') + '</ul>' :
            data.phase === 'REGISTRATION' && data.launchReady === true ?
                '<p><button class="button" name="send" value="/pgdraftlaunch">Start Tournament</button></p>' :
            '<p>All six teams submitted. Final checks required before starting.</p>');
    return '<p><strong>Season 1 · ' + escapeText(data.phase.replace(/_/g, ' ')) + '</strong> · ' +
        count(data.submitted, 6) + '/6 submitted</p><table style="width:100%;text-align:left">' +
        '<thead><tr><th>Coach</th><th>Owned</th><th>Registration</th></tr></thead><tbody>' + rows +
        '</tbody></table>' + control + launch + '<h3>Matches in progress</h3>' +
        (games ? '<ul>' + games + '</ul>' : '<p>No matches in progress.</p>') +
        '<p>Completed · Regular season ' + count(data.regularDone, 15) + '/15 · Playoffs ' +
        count(data.playoffDone, 7) + '/7</p>' + pgMatchReview(data);
}
const pgAdminCommands: Chat.ChatCommands = {
    async pgdraftreviewretry(target, room, user, connection) {
        const actor = user.id;
        const allowed = () => pgAdminAllowed(user, actor, connection) && user.can('lockdown') &&
            connection.openPages?.has(PAGE) && !pgInviteCurrent(actor)?.practice;
        if (!allowed()) return this.errorReply('Administrator access required.');
        const id = target.trim();
        const event = pgPendingResults.get(id);
        if (!event || pgResultSending.has(id) || !/^battle-gen4pokeguysdraft-[0-9]+$/.test(id)) {
            return this.errorReply('No pending score. Refresh admin status.');
        }
        try {
            const data = await pgRoomAPI('draft_admin_status', {actorId: actor, adminVerified: true}) as unknown as PgAdminData;
            if (!allowed() || pgPendingResults.get(id) !== event || pgResultSending.has(id) ||
                data.ok !== true || data.season !== SEASON || data.reviewVersion !== 1 ||
                !['ROUND_ROBIN', 'PLAYOFFS'].includes(data.phase) ||
                !data.active.some(g => g.matchId === event.matchId && g.battleId === id &&
                    ((g.first === event.p1 && g.second === event.p2) || (g.second === event.p1 && g.first === event.p2)))) {
                return this.errorReply('Match changed or unavailable. Check standings and refresh.');
            }
            const saved = await pgSendResult(event);
            if (allowed()) connection.send('|popup|' + (saved ? 'Score confirmed. Refresh admin status.' :
                'Still unconfirmed. Check the replay and match record.'));
        } catch {
            if (allowed()) return this.errorReply('Unable to verify result. Refresh admin status.');
        }
    },
    async pgdraftadmin(target, room, user, connection) {
        const actor = user.id;
        const allowed = () => pgAdminAllowed(user, actor, connection) &&
            connection.openPages?.has(PAGE) && !pgInviteCurrent(actor)?.practice;
        if (!allowed() || target.trim()) return this.errorReply('Open Draft Tournament as an administrator.');
        const page = loadDraft(user, connection, undefined, true);
        const pageTicket = requests.get(connection);
        let body: string;
        try {
            const data = await pgRoomAPI('draft_admin_status', {actorId: actor, adminVerified: true});
            body = pgAdminDetails(data as unknown as PgAdminData);
        } catch {
            body = '<p>Admin status unavailable. Check the API deployment and refresh.</p>';
        }
        const html = await page;
        if (!html || requests.get(connection) !== pageTicket || !allowed()) return;
        connection.send('>view-' + PAGE + '\n|title|' + title + '\n|pagehtml|' +
            html + pgAdminBox(body));
    },
};
Object.assign(commands, pgAdminCommands);

const pgRegistrationConfirm = new WeakMap<Connection, {actor: string; token: string; expires: number}>();
const pgRegistrationCommands: Chat.ChatCommands = {
    async pgdraftopenregistration(target, room, user, connection) {
        const actor = user.id;
        const allowed = () => pgAdminAllowed(user, actor, connection) &&
            connection.openPages?.has(PAGE) && !pgInviteCurrent(actor)?.practice;
        if (!allowed()) return this.errorReply('Administrator access required.');
        const prior = pgRegistrationConfirm.get(connection);
        pgRegistrationConfirm.delete(connection);
        const arg = target.trim();
        if (!arg) {
            const ticket = {};
            requests.set(connection, ticket);
            try {
                const data = await pgRoomAPI('draft_admin_status', {actorId: actor, adminVerified: true});
                if (!allowed() || requests.get(connection) !== ticket) return;
                if (data.ok !== true || data.season !== 1 || data.phase !== 'AUCTION' || data.registrationBlock !== '') {
                    return this.errorReply('Registration is unavailable. Refresh admin status.');
                }
                const token = Date.now().toString(36) + '-' + (++pgInviteNumber).toString(36);
                pgRegistrationConfirm.set(connection, {actor, token, expires: Date.now() + 60000});
                const prompt = '<h2>Open Season 1 registration?</h2><p>All six rosters are complete. Coaches will be able to submit and edit their nine sets. Matches will remain closed.</p>' +
                    '<button class="button" name="send" value="/pgdraftopenregistration ' + token + '">Confirm opening registration</button> ' +
                    '<button class="button" name="send" value="/pgdraftopenregistration cancel">Cancel</button>';
                connection.send('>view-' + PAGE + '\n|pagehtml|' + frame(prompt));
            } catch {
                if (allowed()) return this.errorReply('Could not check registration. Refresh the page.');
            }
            return;
        }
        if (arg === 'cancel') return pgInviteRefresh(user, connection);
        if (!prior || prior.actor !== actor || prior.token !== arg || Date.now() >= prior.expires) {
            return this.errorReply('Confirmation expired. Refresh admin status.');
        }
        let message = 'Opening was not confirmed. Check admin status before retrying.';
        try {
            const result = await pgRoomAPI('draft_open_registration', {
                actorId: actor, adminVerified: true, confirmation: 'OPEN_SEASON_1',
            });
            if (result.ok === true && result.season === 1 && result.phase === 'REGISTRATION') {
                message = 'Registration is open. Coaches may submit teams. Matches remain closed.';
            }
        } catch {
            // The response may have been lost. Read the phase before any further action.
        }
        if (allowed()) {
            connection.send('|popup|' + message);
            await pgInviteRefresh(user, connection);
        }
    },
};
Object.assign(commands, pgRegistrationCommands);

const pgLaunchConfirm = new WeakMap<Connection, {actor: string; token: string; expires: number}>();
const pgLaunchCommands: Chat.ChatCommands = {
    async pgdraftlaunch(target, room, user, connection) {
        const actor = user.id;
        const allowed = () => pgAdminAllowed(user, actor, connection) &&
            connection.openPages?.has(PAGE) && !pgInviteCurrent(actor)?.practice;
        if (!allowed()) return this.errorReply('Administrator access required.');
        const prior = pgLaunchConfirm.get(connection);
        pgLaunchConfirm.delete(connection);
        const arg = target.trim();
        if (!arg) {
            const ticket = {};
            requests.set(connection, ticket);
            try {
                const data = await pgRoomAPI('draft_admin_status', {actorId: actor, adminVerified: true});
                if (!allowed() || requests.get(connection) !== ticket) return;
                if (data.ok !== true || data.season !== 1 || data.phase !== 'REGISTRATION' || data.launchReady !== true) {
                    return this.errorReply('Tournament launch is unavailable. Refresh admin status.');
                }
                const token = Date.now().toString(36) + '-' + (++pgInviteNumber).toString(36);
                pgLaunchConfirm.set(connection, {actor, token, expires: Date.now() + 60000});
                const prompt = '<h2>Start the Season 1 Draft Tournament?</h2><p>This locks all six registered teams and makes all 15 matches available immediately. Coaches can still change held items and team order.</p>' +
                    '<button class="button" name="send" value="/pgdraftlaunch ' + token + '">Confirm tournament start</button> ' +
                    '<button class="button" name="send" value="/pgdraftlaunch cancel">Cancel</button>';
                connection.send('>view-' + PAGE + '\n|pagehtml|' + frame(prompt));
            } catch {
                if (allowed()) return this.errorReply('Could not check tournament readiness. Refresh the page.');
            }
            return;
        }
        if (arg === 'cancel') return pgInviteRefresh(user, connection);
        if (!prior || prior.actor !== actor || prior.token !== arg || Date.now() >= prior.expires) {
            return this.errorReply('Confirmation expired. Refresh admin status.');
        }
        let message = 'Launch was not confirmed. Check admin status before retrying.';
        try {
            const result = await pgRoomAPI('draft_launch', {
                actorId: actor, adminVerified: true, confirmation: 'LAUNCH_SEASON_1',
            });
            if (result.ok === true && result.season === 1 && result.phase === 'ROUND_ROBIN') {
                message = 'Season 1 started. All 15 matches are available.';
            }
        } catch {
            // The response may have been lost. Read the phase before any further action.
        }
        if (allowed()) {
            connection.send('|popup|' + message);
            await pgInviteRefresh(user, connection);
        }
    },
};
Object.assign(commands, pgLaunchCommands);

type PgDecision = {actor: string; token: string; expires: number; matchId: string; battleId: string;
    p1: string; p2: string; decision?: string; winner?: string; loserKO?: number};
const pgDecisionTickets = new WeakMap<Connection, PgDecision>();
const pgDeciding = new Set<string>();
function pgCanReview(id: string) {
    return /^battle-gen4pokeguysdraft-[0-9]{1,60}$/.test(id) &&
        !pgPendingResults.has(id) && !pgResultSending.has(id) && !pgDeciding.has(id) &&
        !Rooms.rooms.has(id as Parameters<typeof Rooms.rooms.has>[0]);
}
function pgDecisionButton(arg: string, label: string) {
    return '<button class="button" name="send" value="/pgdraftresolve ' + escapeText(arg) +
        '">' + escapeText(label) + '</button> ';
}
function pgDecisionLink(id: string) {
    return pgCanReview(id) ? ' ' + pgDecisionButton(id, 'Resolve match') : ' Close the ended room before resolving.';
}
const pgDecisionCommands: Chat.ChatCommands = {
    async pgdraftresolve(target, room, user, connection) {
        const actor = user.id;
        const allowed = () => pgAdminAllowed(user, actor, connection) && user.can('lockdown') &&
            connection.openPages?.has(PAGE) && !pgInviteCurrent(actor)?.practice;
        if (!allowed()) return this.errorReply('Administrator access required.');
        const prior = pgDecisionTickets.get(connection);
        pgDecisionTickets.delete(connection);
        const parts = target.trim().split(/ +/);
        const ticket = {};
        requests.set(connection, ticket);
        if (parts[0] === 'cancel') return pgInviteRefresh(user, connection);
        const fresh = parts.length === 1;
        const expired = () => !prior || prior.actor !== actor || prior.token !== parts[0] || prior.expires <= Date.now();
        if (!fresh && expired()) return this.errorReply('Decision expired. Refresh admin status.');
        const id = fresh ? parts[0] : prior!.battleId;
        const blocked = () => this.errorReply('Match unavailable or changed. Refresh admin status.');
        if (!pgCanReview(id)) return blocked();
        try {
            const data = await pgRoomAPI('draft_admin_status', {actorId: actor, adminVerified: true}) as unknown as PgAdminData;
            if (!allowed() || requests.get(connection) !== ticket) return;
            const g = data.active?.find(x => x.battleId === id);
            if (!g || !data.ok || data.season !== 1 || data.resolutionVersion !== 1 ||
                !['ROUND_ROBIN','PLAYOFFS'].includes(data.phase) || !pgCanReview(id) ||
                (!fresh && (expired() || prior!.matchId !== g.matchId || prior!.p1 !== g.first || prior!.p2 !== g.second))) {
                return blocked();
            }
            const token = Date.now().toString(36) + '-' + (++pgInviteNumber).toString(36);
            const next: PgDecision = {actor, token, expires: Date.now() + 60000, matchId: g.matchId,
                battleId: id, p1: g.first, p2: g.second};
            const heading = '<h2>Resolve match</h2><p>' + escapeText(g.first + ' vs ' + g.second + ' · ' + g.matchId + ' · ' + id) + '</p>';
            const show = (body: string) => {
                pgDecisionTickets.set(connection, next);
                connection.send('>view-' + PAGE + '\n|pagehtml|' + frame(heading + body + '<p>' + pgDecisionButton('cancel','Cancel') + '</p>'));
            };
            if (fresh) {
                let body = '<p>Check the replay and confirm the outcome with both coaches. If the battle was interrupted without a result, reopen the fixture.</p>' +
                    pgDecisionButton(token + ' REPLAY','Allow rematch');
                for (const [i, name] of [g.first,g.second].entries()) {
                    body += '<h3>' + escapeText(name) + ' wins</h3>';
                    for (const kind of ['NORMAL','FORFEIT']) {
                        body += '<p>' + (kind === 'NORMAL' ? 'Played' : 'Forfeit') + ' ';
                        for (let k = 0; k < 6; k++) body += pgDecisionButton(token + ' ' + kind + ' ' + i + ' ' + k, '6–' + k);
                        body += '</p>';
                    }
                }
                return show(body);
            }
            if (!prior!.decision) {
                let question = 'Reopen this fixture for a new battle? No score will be awarded.';
                if (parts[1] === 'REPLAY' && parts.length === 2) {
                    next.decision = 'REPLAY';
                } else {
                    if (parts.length !== 4 || !['NORMAL','FORFEIT'].includes(parts[1]) ||
                        !/^[01]$/.test(parts[2]) || !/^[0-5]$/.test(parts[3])) return blocked();
                    next.decision = parts[1];
                    next.winner = parts[2] === '0' ? g.first : g.second;
                    next.loserKO = Number(parts[3]);
                    question = 'Record ' + next.winner + ' winning 6–' + next.loserKO + ' (' + next.decision +
                        ')? This updates standings and may advance the bracket.';
                }
                return show('<p>' + escapeText(question) + '</p>' + pgDecisionButton(token + ' confirm','Confirm decision'));
            }
            if (parts.length !== 2 || parts[1] !== 'confirm') return blocked();
            const {matchId,battleId,p1,p2,decision,winner,loserKO} = prior!;
            pgDeciding.add(id);
            try {
                const result = await pgRoomAPI('draft_resolve', {actorId: actor, adminVerified: true,
                    confirmation: 'REVIEWED_SEASON_1', roomInactive: true, matchId, battleId, p1, p2, decision, winner, loserKO});
                const ok = result.ok === true && result.season === 1 && result.matchId === matchId &&
                    result.battleId === id && result.decision === decision;
                if (ok) pgReviewRooms.delete(id);
                if (!allowed()) return;
                connection.send('|popup|' + (ok ? (decision === 'REPLAY' ? 'Fixture reopened. Coaches may challenge again.' :
                    'Result recorded. Refresh standings.') : result.reason === 'RECENT' ?
                    'Recent reservation. Wait three minutes after the reservation and refresh.' :
                    'Decision unconfirmed. Check the match and standings before retrying.'));
                await pgInviteRefresh(user, connection);
            } finally { pgDeciding.delete(id); }
        } catch {
            if (allowed()) return this.errorReply('Could not verify the decision. Check standings before retrying.');
        }
    },
};
Object.assign(commands, pgDecisionCommands);

type PgArchiveSnapshot = {
    season: number; champion: string;
    places: {place:number; coach:string; seed:number; wins:number; losses:number; ko:number; lost:number; diff:number}[];
    games: {matchId:string; stage:string; round:number; first:string; second:string; winner:string;
        firstKO:number; secondKO:number; type:string}[];
};
// 25O. Only use this generator for the authenticated Season 999 preview.
// Totals from the archive stay separate from illustrative battle data.
function pgSampleStats(snapshot: PgArchiveSnapshot) {
    if (snapshot.season !== 999 || snapshot.places.length !== 6 || snapshot.games.length !== 22) {
        throw new Error('Expected test archive');
    }
    const rosters = [
        'Scizor Togekiss Rhyperior Ludicolo Bronzong Milotic Gallade Donphan Yanmega',
        'Gengar Starmie Snorlax Heracross Aerodactyl Flareon Vaporeon Machamp Dugtrio',
        'Gyarados Mamoswine Skarmory Weavile Jolteon Tentacruel Breloom Espeon Steelix',
        'Metagross Infernape Kingdra Lanturn Crobat Blissey Umbreon Nidoqueen Froslass',
        'Flygon Empoleon Arcanine Gliscor Roserade Porygon-Z Miltank Spiritomb Hitmontop',
        'Swampert Lucario Alakazam Forretress Dragonite Slowbro Azumarill Magnezone Leafeon',
    ];
    let state = 999;
    const pick = (n: number) => {
        state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
        return Math.floor(state / 4294967296 * n);
    };
    const coaches = snapshot.places.map((p,i) => ({
        name:p.coach, games:0, wins:0, kills:0, lost:0, damage:0, taken:0,
        mons:rosters[i].split(' ').map(name => ({name, games:0, wins:0, kills:0, deaths:0, damage:0, taken:0})),
    }));
    const matches = new Map<string,{turns:number; seconds:number; first:number; second:number}>();
    for (const g of snapshot.games) {
        const sides = [g.first,g.second].map((name,i) => {
            const coach = coaches.find(c => c.name === name);
            if (!coach) throw new Error('Unknown coach');
            const won = name === g.winner;
            coach.games++;
            if (won) coach.wins++;
            coach.kills += i === 0 ? g.firstKO : g.secondKO;
            coach.lost += i === 0 ? g.secondKO : g.firstKO;
            const pool = coach.mons.slice();
            const team = Array.from({length:6},() => pool.splice(pick(pool.length),1)[0]);
            for (const m of team) {
                m.games++;
                if (won) m.wins++;
            }
            return {coach,team};
        });
        const damage = [0,0];
        // Simulate one side losing HP. Only direct finishing blows earn individual KOs.
        for (let i = 0; i < 2; i++) {
            const from = sides[i], to = sides[1-i];
            const credited = i === 0 ? g.firstKO : g.secondKO;
            const deaths = g.type === 'FORFEIT' && credited === 6 ? 4 : credited;
            for (let j = 0; j < 6; j++) {
                const target = to.team[j];
                const hp = 260 + pick(145);
                const lost = j < deaths ? hp + (pick(4) === 0 ? pick(140) : 0) : pick(hp);
                const attacker = from.team[pick(6)];
                const assist = pick(Math.floor(lost / 2) + 1);
                from.team[pick(6)].damage += assist;
                attacker.damage += lost - assist;
                target.taken += lost;
                if (j < deaths) {
                    target.deaths++;
                    if (pick(5) !== 0) attacker.kills++;
                }
                damage[i] += lost;
            }
            from.coach.damage += damage[i];
            to.coach.taken += damage[i];
        }
        const turns = 12 + pick(g.type === 'FORFEIT' ? 12 : 35);
        matches.set(g.matchId,{turns,seconds:turns*(12+pick(17))+pick(60),first:damage[0],second:damage[1]});
    }
    return {coaches,matches};
}
function pgArchiveView(snapshot: PgArchiveSnapshot, test = false) {
    const sample = test && snapshot.season === 999 ? pgSampleStats(snapshot) : null;
    const esc = (v: unknown) => escapeText(String(v));
    const num = (v: number) => v.toLocaleString('en-US');
    const clock = (n: number) => Math.floor(n/60) + ':' + String(n%60).padStart(2,'0');
    const table = (head:string[], rows:(string|number)[][]) =>
        '<div style="overflow-x:auto"><table style="width:100%;text-align:left;white-space:nowrap;border-collapse:collapse">' +
        '<thead><tr>' + head.map(v=>'<th style="padding:5px 8px">'+esc(v)+'</th>').join('') + '</tr></thead><tbody>' +
        rows.map((row,i)=>'<tr'+(i%2?' style="background:rgba(100,130,160,0.09)"':'')+'>'+
            row.map(v=>'<td style="padding:5px 8px">'+esc(v)+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>';
    let html = '<h3>Champion · '+esc(snapshot.champion)+'</h3>';
    if (sample) html += '<div class="infobox" style="padding:10px"><strong>Season 999 · Sample battle stats</strong>' +
        '<br />Placements, wins and team KOs come from the test archive. Rosters, individual stats, raw HP, turns and times are simulated.</div>';
    html += '<h3>Final places · Regular-season records</h3>' +
        table(['Place','Coach','Seed','W–L','KOs–Lost','Diff'],snapshot.places.map(p =>
            [p.place,p.coach,p.seed,p.wins+'–'+p.losses,p.ko+'–'+p.lost,(p.diff>0?'+':'')+p.diff]));
    const totals = snapshot.places.map((p,i) => {
        const games = snapshot.games.filter(g=>g.first===p.coach || g.second===p.coach);
        const wins = games.filter(g=>g.winner===p.coach).length;
        const kills = games.reduce((n,g)=>n+(g.first===p.coach?g.firstKO:g.secondKO),0);
        const lost = games.reduce((n,g)=>n+(g.first===p.coach?g.secondKO:g.firstKO),0);
        const c = sample?.coaches[i];
        return [p.coach,games.length,wins,games.length-wins,kills,lost,...(c?[num(c.damage),num(c.taken)]:[])];
    });
    html += '<h3>Tournament totals</h3><p>Regular season and playoffs combined. Team KOs include forfeit adjustments.</p>' +
        table(['Coach','Games','Wins','Losses','KOs','Lost',...(sample?['HP for','HP against']:[])],totals);
    if (sample) {
        const all = Array.from(sample.matches.values());
        html += '<p><strong>Sample averages</strong> · '+(all.reduce((n,m)=>n+m.turns,0)/all.length).toFixed(1)+
            ' turns · '+clock(Math.round(all.reduce((n,m)=>n+m.seconds,0)/all.length))+' per battle</p>' +
            '<h3>Pokémon stats · Sample</h3><p>Select a coach to see all nine. Games and win rate count appearances in the chosen six. ' +
            'Only direct attacks earn individual KOs. K/D shows a dash when there are no deaths. Damage is measured in raw HP.</p>';
        for (const c of sample.coaches) {
            const sorted = c.mons.slice().sort((a,b)=>b.kills-a.kills || b.damage-a.damage);
            html += '<details style="margin:8px 0"><summary style="cursor:pointer;padding:6px"><strong>'+esc(c.name)+
                '</strong> · '+esc(sorted[0].name)+' leads with '+sorted[0].kills+' KOs</summary>'+
                table(['Pokémon','Games','KOs','Deaths','K/D','HP dealt','HP taken','Win %'],sorted.map(m=>
                    [m.name,m.games,m.kills,m.deaths,m.deaths?(m.kills/m.deaths).toFixed(2):'—',
                        num(m.damage),num(m.taken),m.games?(100*m.wins/m.games).toFixed(1)+'%':'—']))+'</details>';
        }
        html += '<p>Match tables show sample HP dealt by the winner and opponent. Time includes decisions and uses minutes and seconds.</p>';
    }
    const labels: Record<string,string> = {QF1:'Quarterfinal 1',QF2:'Quarterfinal 2',SF1:'Semifinal 1',SF2:'Semifinal 2',
        FIFTH:'5th place',THIRD:'3rd place',FINAL:'Final'};
    const key = (s:string) => s.split('-').pop() || '';
    for (const stage of ['PLAYOFF','REGULAR']) {
        const games = snapshot.games.filter(g=>g.stage===stage);
        const order = Object.keys(labels);
        games.sort((a,b)=>stage==='PLAYOFF'?order.indexOf(key(a.matchId))-order.indexOf(key(b.matchId)):a.round-b.round);
        html += '<h3>'+(stage==='PLAYOFF'?'Playoffs':'Regular season')+'</h3>'+
            table(['Game','Winner','Score','Opponent','Result',...(sample?['Turns','Time','Winner HP dealt','Opp. HP dealt']:[])],games.map(g=>{
                const m = sample?.matches.get(g.matchId);
                const first = g.winner===g.first;
                return [stage==='PLAYOFF'?labels[key(g.matchId)]:'Round '+g.round,g.winner,
                    '6–'+Math.min(g.firstKO,g.secondKO),first?g.second:g.first,g.type==='FORFEIT'?'Forfeit':'Played',
                    ...(m?[m.turns,clock(m.seconds),num(first?m.first:m.second),num(first?m.second:m.first)]:[])];
            }));
    }
    return html;
}
const pgArchiveCommands: Chat.ChatCommands = {
    async pgdraftarchive(target, room, user, connection) {
        const actor = user.id;
        const arg = target.trim();
        const test = arg === '999';
        const allowed = () => connection.user === user && pgInviteOnline(user,actor) &&
            connection.openPages?.has(PAGE) && !pgInviteCurrent(actor)?.practice &&
            (!test || pgAdminAllowed(user,actor,connection));
        if ((arg && !test) || !allowed()) return this.errorReply('Archive unavailable.');
        const ticket = {};
        requests.set(connection,ticket);
        const season = test ? 999 : SEASON;
        let body = '';
        try {
            const data = await pgRoomAPI('draft_archive',{actorId:actor,archiveSeason:season,adminVerified:test});
            if (data.ok !== true || data.season !== season) throw new Error('Archive unavailable');
            if (!test && data.empty === true) body = '<p>No official seasons have been archived yet.</p>';
            else {
                const snap = data.snapshot as PgArchiveSnapshot;
                if (data.test !== test || snap.season !== season) throw new Error('Wrong season');
                body = pgArchiveView(snap,test);
            }
        } catch {
            body = '<p>Could not verify the archive. Return to the tournament and try again.</p>';
        }
        if (!allowed() || requests.get(connection) !== ticket) return;
        const back = '<button class="button" name="send" value="/pgdraftrefresh">Back to tournament</button>';
        const heading = test ? 'Test archive · Season 999 · Admin only' : 'Draft Tournament history';
        connection.send('>view-' + PAGE + '\n|pagehtml|<div class="pad" style="max-width:800px;margin:auto;padding:16px">' +
            back + '<h2>' + heading + '</h2>' + body + '<p>' + back + '</p></div>');
    },
};
Object.assign(commands,pgArchiveCommands);

// 25P. Practice only. Read the room in memory, never retain the battle log.
const pgPracticeClock = new WeakMap<PgOfficialBattle, number>();
type PgPracticeMon = {species:string; hp:number; max:number; taken:number; dealt:number; kills:number; dead:boolean};
function pgPracticeMeasure(lines:string[], elapsed:number) {
    const teams = [new Map<string,PgPracticeMon>(),new Map<string,PgPracticeMon>()];
    const active: (PgPracticeMon|undefined)[] = [];
    let turn = 0, started = false, exact = true, direct = -1, invalid = false;
    let split = 0;
    const side = (s:string) => /^p1a: /.test(s) ? 0 : /^p2a: /.test(s) ? 1 : -1;
    const finishers = new Map<PgPracticeMon,PgPracticeMon>();
    for (const line of lines) {
        if (split === 1) { split = 0; continue; }
        if (line.startsWith('|split|')) { split = 2; continue; }
        if (split === 2) split = 1;
        const f = line.split('|'), tag = f[1];
        if (tag === 'start') { started = true; continue; }
        if (tag === 'turn') {
            const n = Number(f[2]);
            if (n !== turn+1) invalid = true;
            if (Number.isSafeInteger(n) && n>0) turn = n;
            direct = -1;
            continue;
        }
        const i = side(f[2] || '');
        if (tag === 'move') {
            direct = i >= 0 && side(f[4] || '') === 1-i ? i : -1;
            continue;
        }
        if (['','upkeep','cant','-start','-end','-activate','-sidestart','-sideend'].includes(tag)) direct = -1;
        if (tag === '-sethp' || tag === 'replace' || tag === '-transform') exact = false;
        if (i < 0) continue;
        const entry = tag === 'switch' || tag === 'drag';
        if (entry || tag === '-damage' || tag === '-heal') {
            const health = (f[entry ? 4 : 3] || '').split(' ')[0];
            const parts = health.split('/');
            const hp = Number(parts[0]), max = Number(parts[1]);
            if (!Number.isInteger(hp) || hp<0 || !health) { exact = false; continue; }
            if (entry) {
                direct = -1;
                const species = f[3].split(',')[0];
                if (!/^[A-Za-z0-9 .:'’♀♂-]{1,40}$/.test(species)) { exact=false; continue; }
                // Current format has Species Clause. No nicknames, moves or builds in the report.
                const prior = teams[i].get(species);
                if (!Number.isInteger(max) || max<=100 || hp>max || (prior && prior.max!==max)) exact = false;
                if (!prior && hp!==max) exact = false;
                const mon = prior || {species,hp,max,taken:0,dealt:0,kills:0,dead:false};
                if (mon.hp!==hp || mon.dead) exact=false;
                mon.hp=hp;
                active[i]=mon;
                teams[i].set(species,mon);
                continue;
            }
            const target=active[i], attacker=active[1-i];
            if (!target || (hp!==0 && max!==target.max) || hp>target.max) {exact=false;continue;}
            finishers.delete(target);
            if (tag === '-damage') {
                const loss=target.hp-hp;
                if (loss<0) exact=false;
                target.taken+=Math.max(0,loss);
                if (attacker && direct===1-i && loss>0 && !f.slice(4).some(x=>x.startsWith('[from]'))) {
                    attacker.dealt+=loss;
                    if (!hp) finishers.set(target,attacker);
                }
            } else if (hp<target.hp) exact=false;
            target.hp=hp;
        } else if (tag==='faint') {
            const target=active[i];
            if (!target || target.dead) {exact=false;continue;}
            const source=finishers.get(target);
            if (source) source.kills++;
            finishers.delete(target);
            target.dead=true;
            direct=-1;
        }
    }
    const mons=teams.map(t=>Array.from(t.values()));
    const valid=started && !invalid && !split && mons.every(t=>t.length>0 && t.length<=6);
    return {turn,seconds:Math.max(0,Math.round(elapsed/1000)),exact:valid && exact,mons};
}
let pgPracticeStatus = 'No practice checked since restart.';
function pgCheckPracticeLog(battle:PgOfficialBattle) {
    const result = pgMeasureRoom(battle);
    if (!result) return 'Practice log unavailable.';
    return result.exact ? 'Last practice log passed the HP check.' : 'Last practice log lacked complete HP data.';
}
function pgMeasureRoom(battle:PgOfficialBattle) {
    const started=pgPracticeClock.get(battle);
    pgPracticeClock.delete(battle);
    if (started===undefined) return null;
    const elapsed=Date.now()-started;
    type Log = {log?:unknown; get?:(channel:number)=>unknown};
    const b=battle as unknown as {room?:{log?:Log}};
    const room=Rooms.rooms.get(battle.roomid as Parameters<typeof Rooms.rooms.get>[0]) as unknown as {log?:Log}|undefined;
    const log=b.room?.log || room?.log;
    const read=(raw:unknown) => {
        const text=typeof raw==='string'?raw:Array.isArray(raw)?raw.join('\n'):'';
        return pgPracticeMeasure(text.split(/\r?\n/),elapsed);
    };
    let result=read(log?.log);
    if (!result.exact && typeof log?.get==='function') {
        const full=read(log.get(-1));
        if (full.exact || full.turn>result.turn) result=full;
    }
    return result;
}
const pgPracticeStatsCommands: Chat.ChatCommands = {
    pgdraftstatscheck() {
        this.checkCan('lockdown');
        const lines=['|start','|switch|p1a: A|Alpha|300/300','|switch|p2a: B|Beta|320/320','|turn|1',
            '|move|p1a: A|Attack|p2a: B','|split|p2','|-damage|p2a: B|70/320','|-damage|p2a: B|22/100',
            '|-heal|p2a: B|90/320','|turn|2','|move|p1a: A|Attack|p2a: B','|-damage|p2a: B|0 fnt',
            '|faint|p2a: B','|switch|p2a: C|Gamma|270/270','|turn|3','|move|p1a: A|Attack|p2a: C',
            '|-damage|p2a: C|10/270','|-damage|p2a: C|0 fnt|[from] psn','|faint|p2a: C'];
        const r=pgPracticeMeasure(lines,90500);
        if (!r.exact || r.turn!==3 || r.seconds!==91 || r.mons[0][0].kills!==1 ||
            r.mons[0][0].dealt!==600 || r.mons[1][0].taken!==340 || r.mons[1][1].taken!==270 ||
            pgPracticeMeasure(lines.map(x=>x.replace('300/300','100/100')),0).exact) {
            return this.errorReply('Practice stats test failed.');
        }
        this.sendReply('Practice stats passed. 3 turns, 1:31, 610 HP lost, 600 direct damage, 1 direct KO. No writes. ' + pgPracticeStatus);
    },
};
Object.assign(commands,pgPracticeStatsCommands);

// Keep only aggregate counters until the score is confirmed. Never send a log or moveset.
const pgStatsQueue = new Map<string, {payload: string; confirmed: boolean; sending: boolean}>();
function pgCaptureStats(battle: PgOfficialBattle, event: PgEndEvent) {
    const m = pgMeasureRoom(battle);
    if (!m?.exact) return false;
    const sides = m.mons.map((team, i) => ({
        coach: i === 0 ? event.p1 : event.p2,
        mons: team.map(mon => {
            const species = Dex.mod('gen4').species.get(mon.species);
            if (!species.exists) throw new Error('Unknown species');
            return {species: toID(species.baseSpecies), dead: mon.dead, kills: mon.kills,
                dealt: mon.dealt, taken: mon.taken};
        }),
    }));
    const payload = JSON.stringify({matchId: event.matchId, battleId: event.battleId, format: event.format,
        winner: event.winner, type: event.type, practice: false, exact: true,
        turn: m.turn, seconds: m.seconds, sides});
    pgStatsQueue.set(event.battleId, {payload, confirmed: false, sending: false});
    return true;
}
async function pgSendStats(id: string) {
    const item = pgStatsQueue.get(id);
    if (!item?.confirmed || item.sending) return false;
    item.sending = true;
    try {
        const fields = JSON.parse(item.payload);
        const res = await pgRoomAPI('draft_battle_stats', fields);
        if (res.ok === true && res.season === SEASON && res.battleId === id && res.matchId === fields.matchId &&
            typeof res.alreadyRecorded === 'boolean') {
            pgStatsQueue.delete(id);
            return true;
        }
    } catch {
        // A retry sends identical counters. The API checks both tables first.
    } finally {
        item.sending = false;
    }
    console.warn('[Draft] Stats unconfirmed', id);
    return false;
}
const pgStatsRetryCommands: Chat.ChatCommands = {
    async pgdraftstatsretry(target, room, user) {
        this.checkCan('lockdown');
        const id = target.trim();
        if (!id) {
            const ids = Array.from(pgStatsQueue).filter(([,v]) => v.confirmed).map(([key]) => key);
            return this.sendReply('Pending stats this session · ' + (ids.join(', ') || 'none'));
        }
        if (!pgStatsQueue.get(id)?.confirmed) return this.errorReply('No confirmed battle awaiting stats.');
        this.sendReply(await pgSendStats(id) ? 'Stats verified.' : 'Stats still unconfirmed. Review the database.');
    },
};
Object.assign(commands,pgStatsRetryCommands);

// 25U. Fetch on demand so roster loading stays independent of the stats service.
type PgLiveStats = {
    pokemon?: {coach:string; species:string; games:number; wins:number; kos:number; faints:number; damage:number; taken:number}[];
    ok:boolean; season:number; tracked:number; seconds:number; turns:number; regular:number; playoffs:number;
    coaches:{id:string; games:number; wins:number; ko:number; lost:number; tracked:number; damage:number; taken:number; direct:number}[];
    games:{id:string; stage:string; round:number; first:string; second:string; winner:string; score:number[]; type:string;
        stats:null|{turns:number;seconds:number;hpLost:number[];direct:number[]}}[];
};
const pgLeaderSort = ['kos','damage','games','wins'] as const;
type PgLeaderSort = typeof pgLeaderSort[number];
function pgLiveView(data:PgLiveStats,actor:string,sort:PgLeaderSort='kos') {
    if (!data.ok || data.season!==SEASON || data.coaches.length!==6 ||
        !data.coaches.some(c=>c.id===actor) || data.games.length!==data.regular+data.playoffs ||
        data.games.filter(g=>g.stats).length!==data.tracked || /test999|D999-/i.test(JSON.stringify(data))) {
        throw new Error('Invalid stats');
    }
    const time=(n:number)=>Math.floor(n/60)+':'+String(n%60).padStart(2,'0');
    const num=(n:number)=>n.toLocaleString('en-US');
    const table=(head:string[],rows:(string|number)[][])=>
        '<div style="overflow-x:auto"><table style="width:100%;text-align:left;white-space:nowrap;border-spacing:7px">' +
        '<thead><tr>'+head.map(s=>'<th>'+escapeText(s)+'</th>').join('')+'</tr></thead><tbody>'+
        rows.map(row=>'<tr>'+row.map(v=>'<td>'+escapeText(String(v))+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>';
    let html='<h2>Season 1 · Live statistics</h2><p>Regular season '+data.regular+'/15 · Playoffs '+data.playoffs+'/7</p>';
    if (!data.games.length) html+='<p>No official matches completed yet. Practice battles are excluded.</p>';
    else {
        html+='<p>Battle stats recorded for <strong>'+data.tracked+' of '+data.games.length+'</strong> completed matches.</p>';
        if (data.tracked) html+='<p>Average battle · '+(data.turns/data.tracked).toFixed(1)+' turns · '+
            time(Math.round(data.seconds/data.tracked))+' including decision time</p>';
    }
    html+='<h3>Coach totals</h3><p>Regular season and playoffs combined. Team KOs include forfeit adjustments.</p>'+
        table(['Coach','Games','Wins','Losses','KOs','Lost','Diff'],data.coaches.map(c=>[
            c.id+(c.id===actor?' (you)':''),c.games,c.wins,c.games-c.wins,c.ko,c.lost,c.ko-c.lost]));
    html+='<h3>Pokémon leaderboard</h3>';
    if (!data.pokemon) {
        html+='<p>Leaderboard unavailable. Check the Step 25W Apps Script deployment.</p>';
    } else if (!data.pokemon.length) {
        html+='<p>Rankings will appear after the first verified official battle with recorded stats.</p>';
    } else {
        const labels={kos:'Direct KOs',damage:'Damage',games:'Appearances',wins:'Wins'};
        const list=data.pokemon.slice().sort((a,b)=>b[sort]-a[sort] ||
            a.species.localeCompare(b.species) || a.coach.localeCompare(b.coach));
        html+='<p>Rank by '+pgLeaderSort.map(k=>k===sort?'<strong>'+labels[k]+'</strong>':
            '<button class="button" name="send" value="/pgdraftlivestats '+k+'">'+labels[k]+'</button>').join(' · ')+'</p>'+
            '<p>Only Pokémon that entered battle count. Wins are team wins in those appearances. KOs and damage count direct attacks only. HP lost includes all sources.</p>';
        let rank=0;
        html+=table(['Rank','Pokémon','Coach','Apps','Wins','Direct KOs','Faints','Damage','HP lost'],list.map((p,i)=>{
            if (!i || p[sort]!==list[i-1][sort]) rank=i+1;
            const mon=Dex.species.get(p.species);
            return [rank,mon.exists?mon.name:p.species,p.coach+(p.coach===actor?' (you)':''),p.games,p.wins,
                p.kos,p.faints,num(p.damage),num(p.taken)];
        }));
    }
    if (!data.games.length) return html;
    html+='<h3>Damage in raw HP</h3><p>For counts all opponent HP lost, including recoil and status. Against counts your own HP lost. Direct counts damage from your attacks. A dash means no verified battle data.</p>'+
        table(['Coach','Tracked','For','Against','Direct'],data.coaches.map(c=>[c.id,c.tracked+'/'+c.games,
            c.tracked?num(c.damage):'—',c.tracked?num(c.taken):'—',c.tracked?num(c.direct):'—']));
    for (const stage of ['REGULAR','PLAYOFF']) {
        const games=data.games.filter(g=>g.stage===stage);
        if (!games.length) continue;
        html+='<h3>'+(stage==='REGULAR'?'Regular season':'Playoffs')+'</h3>'+
            table(['Game','Winner','Score','Opponent','Result','Turns','Time','HP for','HP against'],games.map(g=>{
                const i=g.winner===g.first?0:1;
                const s=g.stats;
                return [stage==='REGULAR'?'Round '+g.round:g.id.slice(3),g.winner,
                    g.score[i]+'–'+g.score[1-i],i===0?g.second:g.first,g.type==='FORFEIT'?'Forfeit':'Played',
                    s?s.turns:'—',s?time(s.seconds):'—',s?num(s.hpLost[1-i]):'—',s?num(s.hpLost[i]):'—'];
            }));
    }
    return html+'<p>Match HP totals are shown from the winner’s perspective.</p>';
}
const pgLiveCommands:Chat.ChatCommands={
    async pgdraftlivestats(target,room,user,connection) {
        const actor=user.id;
        const allowed=()=>connection.user===user && pgInviteOnline(user,actor) &&
            connection.openPages?.has(PAGE) && !pgInviteCurrent(actor)?.practice;
        const sort=(target.trim() || 'kos') as PgLeaderSort;
        if (!pgLeaderSort.includes(sort)) return this.errorReply('Choose kos, damage, games or wins.');
        if (!allowed()) return this.errorReply('Open Draft Tournament with your coach account.');
        const ticket={};
        requests.set(connection,ticket);
        let body:string;
        try {
            const data=await pgRoomAPI('draft_live_stats',{actorId:actor,leaders:true});
            body=pgLiveView(data as unknown as PgLiveStats,actor,sort);
        } catch {
            body='<p>Live statistics unavailable. Refresh to try again.</p>';
        }
        if (!allowed() || requests.get(connection)!==ticket) return;
        const buttons='<button class="button" name="send" value="/pgdraftrefresh">Back to tournament</button> '+
            '<button class="button" name="send" value="/pgdraftlivestats ' + sort + '">Refresh stats</button>';
        connection.send('>view-'+PAGE+'\n|pagehtml|'+frame(buttons+body));
    },
};
Object.assign(commands,pgLiveCommands);



