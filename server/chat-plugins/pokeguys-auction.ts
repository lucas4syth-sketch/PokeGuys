async function auctionRequest(
    action: string,
    data: Record<string, unknown> = {}
) {
    const url = process.env.POKEGUYS_AUCTION_API_URL;
    const secret = process.env.POKEGUYS_AUCTION_API_SECRET;

    if (!url || !secret) {
        throw new Error("Auction API is not configured.");
    }

    const response = await fetch(url, {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({...data, action, secret}),
        signal: AbortSignal.timeout(25000),
    });

    if (!response.ok) {
        throw new Error("Auction API connection failed.");
    }

    return await response.json();
}

export const commands: Chat.ChatCommands = {
    async auctionhealth(target, room, user) {
    this.checkCan('bypassall');

        try {
            const result = await auctionRequest('health');

            if (!result.ok) {
                return this.errorReply("Auction API rejected the request.");
            }

            this.sendReply("PokeGuys Auction API connected!");
} catch (error) {
    this.errorReply(
        "Auction API error: " +
        (error instanceof Error ? error.message : String(error))
    );
}
    },
};
export const pages: Chat.PageTable = {
    async pokeguysauction(query, user) {
        this.title = "PokeGuys Auction";

        if (!user.named || !user.registered) {
            return '<div class="pad">Please log in to access the auction.</div>';
        }

        try {
            const result = await auctionRequest('auction_state', {
                season: 1,
                actorId: user.id,
                isAdmin: user.can('bypassall'),
            });

            if (!result.ok) {
                return '<div class="pad">Auction access unavailable.</div>';
            }

            return `
                <div class="pad">
                    <h1>PokeGuys Auction</h1>
                    <h2>Season 1</h2>
                    <p>Budget: $1,000</p>
                    <p>Roster size: 9 Pokémon</p>
                    <p>493 Pokémon available</p>
                    <p>The auction is currently being prepared.</p>
                </div>
            `;
        } catch {
            return '<div class="pad">Auction connection failed.</div>';
        }
    },
};
