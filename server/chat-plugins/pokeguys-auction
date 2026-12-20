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
        this.checkCan('hotpatch');

        try {
            const result = await auctionRequest('health');

            if (!result.ok) {
                return this.errorReply("Auction API rejected the request.");
            }

            this.sendReply("PokeGuys Auction API connected!");
        } catch {
            this.errorReply("Unable to connect to the Auction API.");
        }
    },
};
