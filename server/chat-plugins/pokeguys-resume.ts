// server/chat-plugins/pokeguys-resume.ts
// Resend only the logged-in player's battle request on the requesting socket.
// Never join a battle, change player slots, submit a choice, or touch the timer.
const lastResume = new WeakMap<Connection, {id: string, time: number}>();

export const commands: Chat.ChatCommands = {
	pgresumebattles(target, room, user, connection) {
		if (!user.named || !user.registered || !user.connected || connection.user !== user ||
			Users.getExact(user.id) !== user || !user.connections.includes(connection)) return;
		const previous = lastResume.get(connection);
		const now = Date.now();
		if (previous?.id === user.id && now - previous.time < 1000) return;
		const wanted = new Set(target.split(','));
		lastResume.set(connection, {id: user.id, time: now});
		for (const id of connection.inRooms) {
			if (!wanted.has(id) || !id.startsWith('battle-') || !user.inRooms.has(id)) continue;
			const battle = Rooms.get(id)?.battle;
			if (!battle || battle.ended || !battle.playerTable[user.id]) continue;
			battle.onConnect(user, connection);
		}
	},
};



