/*
 * PokeGuys Auction — test-season interface and searchable catalogue.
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
    catalogue?: CatalogueData;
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
            '/join view-' + pageKey(testing ? 1 : AUCTION_TEST_SEASON)) + ' ' +
            button('Pokémon Catalogue', '/join view-' + catalogueKey(season)) + ' ' +
button('Draft Tournament', '/join view-pokeguysdraft') + '</p>',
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
        let html = '';
        if (writable && state.canNominate) {
            html += '<p><strong>It’s your turn to nominate.</strong></p>' +
                '<p>' + button('Browse Pokémon and prices', '/join view-' + catalogueKey(season)) + '</p>' +
                '<form data-submitsend="/pgauction ' + season +
                ' nominate {species}"><label>Pokémon name <input name="species" type="text" ' +
                'placeholder="e.g. Magikarp" maxlength="50" /></label> ' +
                '<button type="submit" class="button notifying">Nominate</button></form>';
        } else {
            html += '<p>Waiting for a nomination.</p>';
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

const CATALOGUE_PAGE = 'pokeguyscatalogue';
const CATALOGUE_PAGE_SIZE = 35;

type CataloguePokemon = {
    speciesId: string;
    name: string;
    minimumBid: number;
    status: 'AVAILABLE' | 'OPEN' | 'SOLD';
    winningPrice: number | null;
};

type CatalogueData = {
    season: number;
    phase: string;
    canNominate: boolean;
    pokemon: CataloguePokemon[];
};

const PRICE_TIERS = [
    {id: 'all', label: 'All prices', min: 0, max: Infinity},
    {id: 'superstar', label: 'Superstar', min: 750, max: Infinity},
    {id: 'premium', label: 'Premium', min: 500, max: 749},
    {id: 'elite', label: 'Elite', min: 300, max: 499},
    {id: 'core', label: 'Core', min: 100, max: 299},
    {id: 'value', label: 'Strong value', min: 60, max: 99},
    {id: 'role', label: 'Role player', min: 30, max: 59},
    {id: 'depth', label: 'Depth', min: 10, max: 29},
    {id: 'filler', label: 'Budget filler', min: 1, max: 9},
    {id: 'free', label: 'Free', min: 0, max: 0},
];

const CATALOGUE_SORTS = [
    {id: 'high', label: 'Price: high to low'},
    {id: 'low', label: 'Price: low to high'},
    {id: 'name', label: 'Name: A–Z'},
];

const CATALOGUE_STATUSES = [
    {id: 'all', label: 'All Pokémon'},
    {id: 'available', label: 'Available'},
    {id: 'open', label: 'Up for auction'},
    {id: 'sold', label: 'Sold'},
];

type CatalogueFilters = {
    search: string;
    tier: string;
    sort: string;
    status: string;
    page: number;
};

function defaultCatalogueFilters(): CatalogueFilters {
    return {search: '', tier: 'all', sort: 'high', status: 'all', page: 1};
}

function catalogueKey(season: number) {
    return season === 1 ? CATALOGUE_PAGE : CATALOGUE_PAGE + '-' + season;
}

function catalogueSearchId(value: string) {
    return value.toLowerCase().normalize('NFD').replace(/[^a-z0-9]/g, '');
}

function priceTier(price: number) {
    return PRICE_TIERS.find(t => t.id !== 'all' && price >= t.min && price <= t.max)?.label || '';
}

function renderCatalogue(data: CatalogueData, filters: CatalogueFilters, notice?: string) {
    const season = data.season;
    const prefix = '/pgcatalogue ' + season + ' ';
    const canNominate = season === AUCTION_TEST_SEASON && data.phase === 'AUCTION' && data.canNominate;
    const query = catalogueSearchId(filters.search);
    const tier = PRICE_TIERS.find(t => t.id === filters.tier) || PRICE_TIERS[0];
    const results = data.pokemon.filter(p =>
        (!query || catalogueSearchId(p.name).includes(query) || p.speciesId.includes(query)) &&
        p.minimumBid >= tier.min && p.minimumBid <= tier.max &&
        (filters.status === 'all' || p.status.toLowerCase() === filters.status)
    ).sort((a, b) => {
        const alpha = a.name.localeCompare(b.name);
        if (filters.sort === 'name') return alpha;
        return (filters.sort === 'low' ? a.minimumBid - b.minimumBid : b.minimumBid - a.minimumBid) || alpha;
    });

    const pageCount = Math.max(1, Math.ceil(results.length / CATALOGUE_PAGE_SIZE));
    const page = Math.max(1, Math.min(filters.page, pageCount));
    const offset = (page - 1) * CATALOGUE_PAGE_SIZE;

    const parts = [
        '<div class="pad" style="max-width:1000px;margin:0 auto;">',
        '<h1 style="margin-bottom:4px">Pokémon Catalogue</h1>',
        '<p><strong>' + (season === AUCTION_TEST_SEASON ? 'Test auction · Season 999' : 'Season ' + season) +
            '</strong> &nbsp; | &nbsp; ' + data.pokemon.length + ' Pokémon &nbsp; | &nbsp; $1,000 budget</p>',
        '<p>' + button('Auction room', '/join view-' + pageKey(season)) + ' ' +
            button('Refresh', prefix + 'refresh') + ' ' +
            button(season === AUCTION_TEST_SEASON ? 'Season 1 catalogue' : 'Test catalogue',
                '/join view-' + catalogueKey(season === AUCTION_TEST_SEASON ? 1 : AUCTION_TEST_SEASON)) + '</p>',
    ];
    if (notice) parts.push('<div class="message-error">' + esc(notice) + '</div>');
    if (canNominate) {
        parts.push('<div class="infobox" style="padding:10px;"><strong>It’s your turn to nominate.</strong> ' +
            'Choose an available Pokémon below, then open the auction room to bid.</div>');
    }
    const filterButtons = (options: {id: string; label: string}[], verb: string, selected: string) =>
        options.map(option => button(option.label, prefix + verb + ' ' + option.id, option.id === selected)).join(' ');
    parts.push('<div class="infobox" style="margin:12px 0;padding:12px;border-radius:8px;">' +
        '<form data-submitsend="' + esc(prefix + 'search {query}') + '">' +
        '<label>Search Pokémon <input type="text" name="query" maxlength="60" ' +
        'placeholder="e.g. Gengar" value="' + esc(filters.search) + '" /></label> ' +
        '<button type="submit" class="button notifying">Search</button> ' +
        button('Clear filters', prefix + 'clear') + '</form>' +
        '<p style="margin:10px 0 5px"><strong>Sort</strong></p><div style="line-height:2.2em">' +
        filterButtons(CATALOGUE_SORTS, 'sort', filters.sort) + '</div>' +
        '<p style="margin:10px 0 5px"><strong>Price tier</strong></p><div style="line-height:2.2em">' +
        filterButtons(PRICE_TIERS, 'tier', filters.tier) + '</div>' +
        '<p style="margin:10px 0 5px"><strong>Availability</strong></p><div style="line-height:2.2em">' +
        filterButtons(CATALOGUE_STATUSES, 'status', filters.status) + '</div></div>');

    const pagination = '<p>' + results.length + ' matching Pokémon · Page ' + page + ' of ' + pageCount + ' &nbsp; ' +
        (page > 1 ? button('Previous', prefix + 'page ' + (page - 1)) + ' ' : '') +
        (page < pageCount ? button('Next', prefix + 'page ' + (page + 1)) : '') + '</p>';
    parts.push(pagination);
    if (results.length) {
        parts.push('<div style="overflow-x:auto;"><table style="width:100%;border-collapse:collapse;text-align:left;">' +
            '<thead><tr><th style="padding:8px;">Pokémon</th><th style="padding:8px;">Minimum bid</th>' +
            '<th style="padding:8px;">Price tier</th><th style="padding:8px;">Status</th>' +
            (canNominate ? '<th style="padding:8px;">Nominate</th>' : '') + '</tr></thead><tbody>');
        for (const pokemon of results.slice(offset, offset + CATALOGUE_PAGE_SIZE)) {
            const status = pokemon.status === 'SOLD' ? 'Sold · ' + dollars(pokemon.winningPrice) :
                pokemon.status === 'OPEN' ? 'Up for auction' : 'Available';
            parts.push('<tr style="border-top:1px solid #98a8b8;">' +
                '<td style="padding:7px;"><psicon pokemon="' + esc(pokemon.speciesId) + '" /> <strong>' +
                esc(pokemon.name) + '</strong></td><td style="padding:7px;white-space:nowrap;"><strong>' +
                dollars(pokemon.minimumBid) + '</strong></td><td style="padding:7px;">' + esc(priceTier(pokemon.minimumBid)) +
                '</td><td style="padding:7px;">' + esc(status) + '</td>' +
                (canNominate ? '<td style="padding:7px;">' +
                    (pokemon.status === 'AVAILABLE' ? button('Nominate', '/pgauction ' + season + ' nominate ' + pokemon.speciesId) : '—') +
                    '</td>' : '') + '</tr>');
        }
        parts.push('</tbody></table></div>', pagination);
    } else {
        parts.push('<p>No Pokémon match your search and filters.</p>');
    }
    parts.push('</div>');
    return parts.join('').replace(/[\r\n]/g, '');
}

type CatalogueViewer = {
    connection: Connection;
    user: User;
    actorId: string;
    key: string;
    season: number;
    generation: number;
    data: CatalogueData | null;
    filters: CatalogueFilters;
};
const catalogueViewers = new Map<Connection, Map<string, CatalogueViewer>>();

function catalogueViewerIsCurrent(viewer: CatalogueViewer) {
    return catalogueViewers.get(viewer.connection)?.get(viewer.key) === viewer &&
        viewer.connection.user === viewer.user && viewer.user.id === viewer.actorId &&
        signedIn(viewer.user) && !!viewer.connection.openPages?.has(viewer.key);
}

function pruneCatalogueViewers() {
    for (const [connection, pages] of catalogueViewers) {
        for (const [key, viewer] of pages) {
            if (!catalogueViewerIsCurrent(viewer)) pages.delete(key);
        }
        if (!pages.size) catalogueViewers.delete(connection);
    }
}

function saveCatalogueViewer(connection: Connection, user: User, key: string, season: number) {
    let pages = catalogueViewers.get(connection);
    if (!pages) {
        pages = new Map();
        catalogueViewers.set(connection, pages);
    }
    const old = pages.get(key);
    const viewer: CatalogueViewer = {
        connection, user, key, season, actorId: user.id, generation: 0,
        data: null, filters: old && old.actorId === user.id ? {...old.filters} : defaultCatalogueFilters(),
    };
    pages.set(key, viewer);
    return viewer;
}

function removeUserCatalogueViewers(user: User) {
    for (const [connection, pages] of catalogueViewers) {
        for (const [key, viewer] of pages) {
            if (viewer.user === user) pages.delete(key);
        }
        if (!pages.size) catalogueViewers.delete(connection);
    }
}

function catalogueErrorHtml(season: number, message: string) {
    return '<div class="pad"><h1>Pokémon Catalogue</h1><p>' + esc(message) + '</p><p>' +
        button('Refresh', '/pgcatalogue ' + season + ' refresh') + ' ' +
        button('Auction room', '/join view-' + pageKey(season)) + '</p></div>';
}

async function requestCatalogue(viewer: CatalogueViewer) {
    const result = await auctionRequest('auction_catalogue', {
        season: viewer.season, actorId: viewer.actorId, isAdmin: isAuctionAdmin(viewer.user),
    });
    if (!result.ok || !result.catalogue || !Array.isArray(result.catalogue.pokemon)) {
        throw new Error(result.error || 'Catalogue unavailable. Check the Auction API deployment.');
    }
    return result.catalogue;
}

function sendCatalogue(viewer: CatalogueViewer, notice?: string) {
    if (!catalogueViewerIsCurrent(viewer)) return;
    const html = viewer.data ? renderCatalogue(viewer.data, viewer.filters, notice) :
        catalogueErrorHtml(viewer.season, notice || 'Loading the catalogue. Try Refresh.');
    viewer.connection.send('>view-' + viewer.key + '\n|title|Pokémon Catalogue\n|pagehtml|' + html);
}

async function refreshCatalogue(viewer: CatalogueViewer, notice?: string) {
    const generation = ++viewer.generation;
    try {
        const data = await requestCatalogue(viewer);
        if (!catalogueViewerIsCurrent(viewer) || viewer.generation !== generation) return;
        viewer.data = data;
        sendCatalogue(viewer, notice);
    } catch {
        if (!catalogueViewerIsCurrent(viewer) || viewer.generation !== generation) return;
        sendCatalogue(viewer, notice || 'Catalogue refresh failed. Try Refresh again.');
    }
}

// A successful auction response contains the public sale history and active
// species, so most catalogue changes need no additional Apps Script request.
// Never reuse the submitting player's private nomination permission for anyone else.
function publishCatalogueChange(season: number, actorId: string, state: AuctionState) {
    pruneCatalogueViewers();
    const sold = new Map(state.history.filter(p => p.status === 'SOLD').map(p => [p.speciesId, p.winningPrice]));
    const canHaveTurn = state.phase === 'AUCTION' && !state.auctionComplete && !state.activeAuction;
    for (const pages of catalogueViewers.values()) {
        for (const viewer of pages.values()) {
            if (viewer.season !== season) continue;
            if (!viewer.data || (canHaveTurn && viewer.actorId !== actorId)) {
                // A completed or unsold lot may have advanced the private turn.
                // Get that viewer's own permission from the API.
                void refreshCatalogue(viewer);
                continue;
            }
            const previous = viewer.data;
            const ownTurn = canHaveTurn && viewer.actorId === actorId && state.canNominate;
            const activeId = state.activeAuction?.speciesId;
            let changed = previous.phase !== state.phase || previous.canNominate !== ownTurn;
            const pokemon = previous.pokemon.map(p => {
                const status: CataloguePokemon['status'] = sold.has(p.speciesId) ? 'SOLD' :
                    activeId === p.speciesId ? 'OPEN' : 'AVAILABLE';
                const winningPrice = sold.get(p.speciesId) ?? null;
                if (p.status === status && p.winningPrice === winningPrice) return p;
                changed = true;
                return {...p, status, winningPrice};
            });
            // Do not rerender on each ordinary price increase. That would
            // interrupt a player typing a search. Availability is unchanged.
            if (!changed) continue;
            viewer.generation++;
            viewer.data = {season, phase: state.phase, canNominate: ownTurn, pokemon};
            sendCatalogue(viewer);
        }
    }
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
    publishCatalogueChange(season, actorId, state);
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
    const viewer = [...(pages?.values() || [])].find(v => v.season === season && viewerIsCurrent(v));
    const catalogue = [...(catalogueViewers.get(connection)?.values() || [])]
        .find(v => v.season === season && catalogueViewerIsCurrent(v));
    if (catalogue) void refreshCatalogue(catalogue, message);
    if (!viewer) return !!catalogue;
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
    async pgcatalogue(target, room, user, connection) {
        if (!signedIn(user)) return this.errorReply('Log into your PokeGuys account first.');
        const [seasonText, verb, ...args] = target.trim().split(/\s+/);
        const season = parseSeason(seasonText);
        if (season !== 1 && season !== AUCTION_TEST_SEASON) {
            return this.errorReply('Unknown auction season.');
        }
        const viewer = catalogueViewers.get(connection)?.get(catalogueKey(season));
        if (!viewer || !catalogueViewerIsCurrent(viewer)) {
            return this.errorReply('Open /join view-' + catalogueKey(season) + ' first.');
        }
        const value = args.join(' ');
        const filters = viewer.filters;
        switch (verb) {
        case 'refresh':
            await refreshCatalogue(viewer);
            return;
        case 'search':
            filters.search = value.slice(0, 60);
            filters.page = 1;
            break;
        case 'tier':
            if (!PRICE_TIERS.some(t => t.id === value)) return;
            filters.tier = value;
            filters.page = 1;
            break;
        case 'sort':
            if (!CATALOGUE_SORTS.some(t => t.id === value)) return;
            filters.sort = value;
            filters.page = 1;
            break;
        case 'status':
            if (!CATALOGUE_STATUSES.some(t => t.id === value)) return;
            filters.status = value;
            filters.page = 1;
            break;
        case 'page':
            if (!/^\d{1,3}$/.test(value)) return;
            filters.page = Math.max(1, Number(value));
            break;
        case 'clear':
            viewer.filters = defaultCatalogueFilters();
            break;
        default:
            return;
        }
        if (viewer.data) sendCatalogue(viewer);
        else await refreshCatalogue(viewer);
    },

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
    async pokeguyscatalogue(query, user, connection) {
        this.title = 'Pokémon Catalogue';
        if (!signedIn(user)) {
            return '<div class="pad"><h1>Pokémon Catalogue</h1><p>Please log in to access the catalogue.</p></div>';
        }
        const season = parseSeason(query[0]);
        if (season !== 1 && season !== AUCTION_TEST_SEASON) {
            return '<div class="pad">Unknown auction season.</div>';
        }
        const key = this.pageid.replace(/^view-/, '');
        const viewer = saveCatalogueViewer(connection, user, key, season);
        const generation = viewer.generation;
        pruneCatalogueViewers();
        try {
            const data = await requestCatalogue(viewer);
            if (!catalogueViewerIsCurrent(viewer) || viewer.generation !== generation) return;
            viewer.data = data;
            return renderCatalogue(data, viewer.filters);
        } catch {
            if (!catalogueViewerIsCurrent(viewer) || viewer.generation !== generation) return;
            return catalogueErrorHtml(season, 'Catalogue connection failed. Try Refresh.');
        }
    },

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
                    button('Refresh', '/join view-' + key) + ' ' +
                    button('Pokémon Catalogue', '/join view-' + catalogueKey(season)) + '</div>';
            }
            return renderAuction(result.state, isAuctionAdmin(user));
        } catch {
            if (!viewerIsCurrent(viewer) || viewer.generation !== generation || user.id !== actorId) return;
            return '<div class="pad"><h1>PokeGuys Auction</h1><p>Auction connection failed.</p>' +
                button('Refresh', '/join view-' + key) + ' ' +
                    button('Pokémon Catalogue', '/join view-' + catalogueKey(season)) + '</div>';
        }
    },
};

export const handlers = {
    onRoomClose(id: string, user: User, connection: Connection, page: boolean) {
        if (!page) return;
        const key = id.replace(/^view-/, '');
        const pages = viewers.get(connection);
        if (pages) {
            pages.delete(key);
            if (!pages.size) viewers.delete(connection);
        }
        const catalogues = catalogueViewers.get(connection);
        if (catalogues) {
            catalogues.delete(key);
            if (!catalogues.size) catalogueViewers.delete(connection);
        }
    },
    onDisconnect(user: User) {
        removeUserViewers(user);
        removeUserCatalogueViewers(user);
    },
    onRename(user: User, oldID: ID, newID: ID) {
        if (oldID !== newID) {
            removeUserViewers(user);
            removeUserCatalogueViewers(user);
        }
    },
};

export function destroy() {
    viewers.clear();
    catalogueViewers.clear();
}
