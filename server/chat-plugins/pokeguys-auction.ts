/*
 * PokeGuys Auction — test-season interface.
 * Replace server/chat-plugins/pokeguys-auction.ts with this file.
 * Season 1 stays read-only until the test auction is approved.
 */

const AUCTION_TEST_SEASON = 999;
const AUCTION_PAGE = 'pokeguysauction';

type AuctionPurchase = {
    speciesId: string;
    name: string;
    price: number;
};

type AuctionOwn = {
    purchases: AuctionPurchase[];
    remainingBudget: number;
    rosterCount: number;
};

type ActiveAuction = {
    auctionId: string;
    speciesId: string;
    name: string;
    minimumBid: number;
    round: number;
    currentBid: number | null;
    nextMinimumBid: number;
    canBid: boolean;
    canPass: boolean;
    youAreLeading: boolean;
    youPassed: boolean;
};

type AuctionState = {
    season: number;
    phase: string;
    auctionComplete: boolean;
    nominationTurn: { playerId: string; displayName: string } | null;
    canNominate: boolean;
    activeAuction: ActiveAuction | null;
    own: AuctionOwn | null;
    history: {
        auctionId: string;
        speciesId: string;
        name: string;
        status: string;
        winningPrice: number | null;
    }[];
};

type AuctionResponse = {
    ok: boolean;
    error?: string;
    service?: string;
    state?: AuctionState;
};

async function auctionRequest(
    action: string,
    data: Record<string, unknown> = {}
): Promise<AuctionResponse> {
    const url = process.env.POKEGUYS_AUCTION_API_URL?.trim();
    const secret = process.env.POKEGUYS_AUCTION_API_SECRET?.trim();

    if (!url || !secret) {
        throw new Error('Auction API is not configured.');
    }

    const response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...data, action, secret }),
        signal: AbortSignal.timeout(25000),
    });
    if (!response.ok) throw new Error('Auction API HTTP ' + response.status);
    const result = await response.json() as AuctionResponse;
    if (!result || typeof result.ok !== 'boolean') {
        throw new Error('Auction API returned an invalid response.');
    }
    return result;
}

function signedIn(user: User) {
    return !!(user.named && user.registered);
}

function isAuctionAdmin(user: User) {
    return signedIn(user) && user.can('bypassall');
}

function esc(value: unknown): string {
    return String(value ?? '').replace(/[&<>"']/g, char => ({
        '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
    }[char] || char));
}

function dollars(value: number | null) {
    return value === null ? 'No bids yet' : '$' + Number(value).toLocaleString('en-US');
}

function parseSeason(value: string | undefined) {
    if (value === undefined || value === '') return 1;
    return /^\d+$/.test(value) && Number.isSafeInteger(Number(value)) && Number(value) > 0 ?
        Number(value) : null;
}

function button(label: string, command: string, primary = false) {
    return '<button type="button" class="button' + (primary ? ' notifying' : '') +
        '" name="send" value="' + esc(command) + '">' + esc(label) + '</button>';
}

function pageKey(season: number) {
    return season === 1 ? AUCTION_PAGE : AUCTION_PAGE + '-' + season;
}

function section(title: string, html: string) {
    return '<div class="infobox" style="margin:12px 0;padding:12px;border-radius:8px;">' +
        '<h3 style="margin-top:0">' + esc(title) + '</h3>' + html + '</div>';
}

function renderAuction(state: AuctionState, admin: boolean, notice?: string) {
    const season = state.season;
    const testing = season === AUCTION_TEST_SEASON;
    const label = testing ? 'Test auction · Season 999' : 'Season ' + season;
    const writable = testing && state.phase === 'AUCTION';
    const refresh = button('Refresh', '/join view-' + pageKey(season));
    const parts: string[] = [
        '<div class="pad" style="max-width:920px;margin:0 auto;">',
        '<h1 style="margin-bottom:2px">PokeGuys Auction</h1>',
        '<p><strong>' + esc(label) + '</strong> &nbsp; | &nbsp; $1,000 budget &nbsp; | &nbsp; 9 Pokémon</p>',
        '<p>' + refresh + ' ' + button(testing ? 'Season 1' : 'Test auction',
            '/join view-' + pageKey(testing ? 1 : AUCTION_TEST_SEASON)) + '</p>',
    ];
    if (notice) parts.push('<div class="message-error">' + esc(notice) + '</div>');

    if (state.phase === 'SETUP') {
        let setup = '<p>The auction is being prepared. Nobody can bid yet.</p>';
        if (admin && testing) {
            setup += '<p>' + button('Start test auction', '/pgauction ' + season + ' open', true) + '</p>';
        }
        parts.push(section('Auction status', setup));
    } else if (state.auctionComplete) {
        parts.push(section('Auction complete', '<p>All nine-Pokémon rosters are complete.</p>'));
    } else if (state.activeAuction) {
        const a = state.activeAuction;
        const icon = '<psicon pokemon="' + esc(a.speciesId) + '" />';
        let controls = '';
        if (a.youAreLeading) {
            controls += '<p><strong>You have the current highest bid.</strong> Waiting for other players.</p>';
        } else if (a.youPassed) {
            controls += '<p>You passed at this price. You can still bid while the auction is open.</p>';
        } else if (!a.canBid) {
            controls += '<p>You cannot bid at this price.</p>';
        }
        if (writable && a.canBid && state.own) {
            const prefix = '/pgauction ' + season + ' bid ' + a.auctionId + ' ' + a.round;
            controls += '<p>' + button('Bid ' + dollars(a.nextMinimumBid),
                prefix + ' ' + a.nextMinimumBid, true) + ' ';
            if (a.canPass) {
                controls += button('Pass', '/pgauction ' + season + ' pass ' + a.auctionId + ' ' + a.round);
            }
            controls += '</p>';
            controls += '<form data-submitsend="' + esc(prefix + ' {amount}') + '">' +
                '<label>Custom bid ($) <input type="number" name="amount" size="7" min="' +
                a.nextMinimumBid + '" max="' + state.own.remainingBudget + '" step="1" value="' +
                a.nextMinimumBid + '" /></label> ' +
                '<button type="submit" class="button">Place bid</button></form>';
        }
        parts.push(section('Now up for auction',
            '<h2>' + icon + ' ' + esc(a.name) + '</h2>' +
            '<p>Starting price: ' + dollars(a.minimumBid) + '</p>' +
            '<p style="font-size:1.6em"><strong>' + dollars(a.currentBid) + '</strong>' +
            (a.currentBid === null ? '' : ' <small>current bid</small>') + '</p>' + controls));
    } else if (state.phase === 'AUCTION') {
        let html = '<p>Nomination turn: <strong>' +
            esc(state.nominationTurn?.displayName || 'Waiting') + '</strong></p>';
        if (writable && state.canNominate) {
            html += '<form data-submitsend="/pgauction ' + season +
                ' nominate {species}"><label>Pokémon name <input name="species" type="text" ' +
                'placeholder="e.g. Magikarp" maxlength="50" /></label> ' +
                '<button type="submit" class="button notifying">Nominate</button></form>';
        } else {
            html += '<p>Waiting for the next nomination.</p>';
        }
        parts.push(section('Nominate a Pokémon', html));
    } else {
        parts.push(section('Auction status', '<p>' + esc(state.phase) + '</p>'));
    }

    if (state.own) {
        const own = state.own;
        let roster = '<p style="font-size:1.3em"><strong>' + dollars(own.remainingBudget) +
            '</strong> remaining &nbsp; | &nbsp; ' + own.rosterCount + '/9 Pokémon</p>';
        if (own.purchases.length) {
            roster += '<ul style="padding-left:20px">';
            for (const p of own.purchases) {
                roster += '<li><psicon pokemon="' + esc(p.speciesId) + '" /> ' + esc(p.name) +
                    ' — ' + dollars(p.price) + '</li>';
            }
            roster += '</ul>';
        } else {
            roster += '<p>No Pokémon purchased yet.</p>';
        }
        parts.push(section('Your private roster', roster));
    }

    let history = '';
    for (const item of state.history.slice(-30).reverse()) {
        history += '<tr><td><psicon pokemon="' + esc(item.speciesId) + '" /> ' +
            esc(item.name) + '</td><td>' + (item.status === 'SOLD' ?
            dollars(item.winningPrice) : 'Unsold') + '</td></tr>';
    }
    parts.push(section('Auction results', history ?
        '<table style="width:100%"><thead><tr><th style="text-align:left">Pokémon</th>' +
        '<th style="text-align:left">Final price</th></tr></thead><tbody>' + history +
        '</tbody></table>' : '<p>No completed auctions yet.</p>'));
    parts.push('</div>');
    return parts.join('').replace(/[\r\n]/g, '');
}

type Viewer = {
    connection: Connection;
    user: User;
    actorId: string;
    key: string;
    season: number;
    generation: number;
};
const viewers = new Map<Connection, Map<string, Viewer>>();

function viewerIsCurrent(viewer: Viewer) {
    return viewers.get(viewer.connection)?.get(viewer.key) === viewer &&
        viewer.connection.user === viewer.user && viewer.user.id === viewer.actorId &&
        signedIn(viewer.user) && !!viewer.connection.openPages?.has(viewer.key);
}

function saveViewer(connection: Connection, user: User, key: string, season: number) {
    let pages = viewers.get(connection);
    if (!pages) {
        pages = new Map();
        viewers.set(connection, pages);
    }
    const viewer: Viewer = { connection, user, actorId: user.id, key, season, generation: 0 };
    pages.set(key, viewer);
    return viewer;
}

function pruneViewers() {
    for (const [connection, pages] of viewers) {
        for (const [key, viewer] of pages) {
            if (!viewerIsCurrent(viewer)) pages.delete(key);
        }
        if (!pages.size) viewers.delete(connection);
    }
}

function deliver(viewer: Viewer, state: AuctionState, notice?: string) {
    if (!viewerIsCurrent(viewer)) return;
    const html = renderAuction(state, isAuctionAdmin(viewer.user), notice);
    viewer.connection.send('>view-' + viewer.key + '\n|title|PokeGuys Auction\n|pagehtml|' + html);
}

function removeUserViewers(user: User) {
    for (const [connection, pages] of viewers) {
        for (const [key, viewer] of pages) {
            if (viewer.user === user) pages.delete(key);
        }
        if (!pages.size) viewers.delete(connection);
    }
}

// No periodic polling. Push the submitting player's own result immediately,
// then request separately redacted state for other authenticated page viewers.
// Generation checks discard an old in-flight refresh after a newer update.
function publishAuctionChange(season: number, actorId: string, state: AuctionState) {
    pruneViewers();
    const groups = new Map<string, { viewer: Viewer; generation: number }[]>();
    for (const pages of viewers.values()) {
        for (const viewer of pages.values()) {
            if (viewer.season !== season) continue;
            viewer.generation++;
            if (viewer.actorId === actorId) {
                deliver(viewer, state);
                continue;
            }
            const group = groups.get(viewer.actorId) || [];
            group.push({ viewer, generation: viewer.generation });
            groups.set(viewer.actorId, group);
        }
    }
    for (const [otherId, group] of groups) {
        void (async () => {
            try {
                const first = group.find(entry => viewerIsCurrent(entry.viewer));
                if (!first) return;
                const result = await auctionRequest('auction_state', {
                    season, actorId: otherId, isAdmin: isAuctionAdmin(first.viewer.user),
                });
                if (!result.ok || !result.state) return;
                for (const entry of group) {
                    if (entry.viewer.generation === entry.generation) {
                        deliver(entry.viewer, result.state);
                    }
                }
            } catch {
                // The refresh button works even when an update is delayed.
            }
        })();
    }
}

async function requestState(user: User, season: number) {
    return auctionRequest('auction_state', {
        season, actorId: user.id, isAdmin: isAuctionAdmin(user),
    });
}

async function auctionError(connection: Connection, user: User, season: number, message: string) {
    const pages = viewers.get(connection);
    if (!pages) return false;
    const viewer = [...pages.values()].find(v => v.season === season && viewerIsCurrent(v));
    if (!viewer) return false;
    const generation = ++viewer.generation;
    try {
        const result = await requestState(user, season);
        if (result.ok && result.state && viewer.generation === generation && viewerIsCurrent(viewer)) {
            deliver(viewer, result.state, message);
            return true;
        }
    } catch {}
    return false;
}

export const commands: Chat.ChatCommands = {
    async auctionhealth(target, room, user) {
        this.checkCan('bypassall');
        try {
            const result = await auctionRequest('health');
            if (!result.ok) return this.errorReply('Auction API rejected the request.');
            this.sendReply('PokeGuys Auction API connected!');
        } catch (error) {
            this.errorReply('Auction API error: ' +
                (error instanceof Error ? error.message : 'Unknown error'));
        }
    },

    async pgauction(target, room, user, connection) {
        if (!signedIn(user)) return this.errorReply('Log into your PokeGuys account first.');
        const [seasonText, verb, ...args] = target.trim().split(/\s+/);
        const season = parseSeason(seasonText);
        if (season !== AUCTION_TEST_SEASON) {
            return this.errorReply('Only the test auction (season 999) is enabled for bids.');
        }

        const actorId = user.id;
        const data: Record<string, unknown> = {
            season, actorId, isAdmin: isAuctionAdmin(user),
        };
        let action: string;
        switch (verb) {
        case 'open':
            if (!isAuctionAdmin(user)) return this.errorReply('Administrator required.');
            action = 'auction_open';
            break;
        case 'nominate': {
            const speciesId = args.join(' ').toLowerCase().replace(/[^a-z0-9]/g, '');
            if (!speciesId || speciesId.length > 50) return this.errorReply('Enter a Pokémon name.');
            action = 'auction_nominate';
            data.speciesId = speciesId;
            break;
        }
        case 'bid':
        case 'pass': {
            const [auctionId, roundText, amountText] = args;
            if (!auctionId || !/^[a-f0-9-]{36}$/i.test(auctionId) ||
                !roundText || !/^\d+$/.test(roundText)) {
                return this.errorReply('Refresh the auction page before bidding.');
            }
            action = verb === 'bid' ? 'auction_bid' : 'auction_pass';
            data.auctionId = auctionId;
            data.round = Number(roundText);
            if (verb === 'bid') {
                if (!amountText || !/^\d+$/.test(amountText) ||
                    !Number.isSafeInteger(Number(amountText))) {
                    return this.errorReply('Enter a whole-dollar bid.');
                }
                data.amount = Number(amountText);
            }
            break;
        }
        default:
            return this.errorReply('Use the controls on /join view-pokeguysauction-999.');
        }
        try {
            const result = await auctionRequest(action, data);
            // A rename/disconnect during the request must not expose private data
            // to a different user. The committed auction action remains valid.
            if (connection.user !== user || user.id !== actorId || !signedIn(user)) return;
            if (!result.ok || !result.state) {
                const message = result.error || 'Auction action failed.';
                if (!(await auctionError(connection, user, season, message))) {
                    this.errorReply(message);
                }
                return;
            }
            publishAuctionChange(season, actorId, result.state);
            const open = [...(viewers.get(connection)?.values() || [])]
                .some(v => v.season === season && viewerIsCurrent(v));
            if (!open) this.sendReply('Auction updated. Open /join view-pokeguysauction-999.');
        } catch {
            this.errorReply('Auction connection failed. Refresh the page before trying again.');
        }
    },
};

export const pages: Chat.PageTable = {
    async pokeguysauction(query, user, connection) {
        this.title = 'PokeGuys Auction';
        if (!signedIn(user)) {
            return '<div class="pad"><h1>PokeGuys Auction</h1><p>Please log in to access the auction.</p></div>';
        }
        const season = parseSeason(query[0]);
        if (season !== 1 && season !== AUCTION_TEST_SEASON) {
            return '<div class="pad">Unknown auction season.</div>';
        }
        const actorId = user.id;
        const key = this.pageid.replace(/^view-/, '');
        const viewer = saveViewer(connection, user, key, season);
        const generation = viewer.generation;
        pruneViewers();
        try {
            const result = await requestState(user, season);
            if (!viewerIsCurrent(viewer) || viewer.generation !== generation) return;
            if (!result.ok || !result.state) {
                return '<div class="pad"><h1>PokeGuys Auction</h1><p>' +
                    esc(result.error || 'Auction access unavailable.') + '</p>' +
                    button('Refresh', '/join view-' + key) + '</div>';
            }
            return renderAuction(result.state, isAuctionAdmin(user));
        } catch {
            if (!viewerIsCurrent(viewer) || viewer.generation !== generation || user.id !== actorId) return;
            return '<div class="pad"><h1>PokeGuys Auction</h1><p>Auction connection failed.</p>' +
                button('Refresh', '/join view-' + key) + '</div>';
        }
    },
};

export const handlers = {
    onRoomClose(id: string, user: User, connection: Connection, page: boolean) {
        if (!page) return;
        const pages = viewers.get(connection);
        if (!pages) return;
        pages.delete(id.replace(/^view-/, ''));
        if (!pages.size) viewers.delete(connection);
    },
    onDisconnect(user: User) {
        removeUserViewers(user);
    },
    onRename(user: User, oldID: ID, newID: ID) {
        if (oldID !== newID) removeUserViewers(user);
    },
};

export function destroy() {
    viewers.clear();
}
