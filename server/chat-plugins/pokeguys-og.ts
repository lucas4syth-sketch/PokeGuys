import { TeamValidator } from '../../sim/team-validator';
import { Teams } from '../../sim/teams';
// OG Tournament | Standalone server plugin
const PAGE='pokeguysog', title='OG Tournament', SEASON=1;
function escapeText(value: string) {
    return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;').replace(/'/g, '&#39;').replace(/[\r\n]/g, ' ');
}

function validateDraftTeam(packed: string) {
    if (!packed || packed.length > 20000) {
        throw new Error('Invalid team data.');
    }

    const team = Teams.unpack(packed);

    if (!team || ![9,12].includes(team.length)) {
        throw new Error('Select your 12 Pokémon or your playoff nine.');
    }

    const validator = new TeamValidator('gen4pokeguysog');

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
type Game = {id:string; stage:string; round:number; player1:string; player2:string; status:string; winner?:string; score?:number[]; battle?:string};
type View = {ok:boolean; reason?:string; n:number; rev:number; phase:string; roster:string[]; saved:string[]; cut:string[]; places:string[];
    ranks:{id:string; rank:number; wins:number; losses:number; ko:number; lost:number; diff:number; h2h:number}[]; games:Game[]};
const tickets = new WeakMap<Connection,object>();
function allowed(user:User,connection:Connection,id:string){
    return connection.user===user && pgInviteOnline(user,id) && connection.openPages?.has(PAGE);
}
function button(cmd:string,label:string){
    return '<button class="button" name="send" value="/'+escapeText(cmd)+'">'+escapeText(label)+'</button>';
}
function frame(body:string){
    return '<div class="pad" style="max-width:880px;margin:auto;padding:16px"><h1>OG Tournament</h1><p>'+
        button('og','Refresh')+' '+button('ogstats','Live stats')+' '+button('og history','History')+'</p>'+body+'</div>';
}
function table(labels:string[],rows:(number|string)[][]){
    return '<div style="overflow-x:auto"><table style="width:100%;border-spacing:6px;text-align:left;white-space:nowrap"><tr>'+
        labels.map(k=>'<th>'+k+'</th>').join('')+'</tr>'+rows.map(row=>'<tr>'+row.map(c=>'<td>'+c+'</td>').join('')+'</tr>').join('')+'</table></div>';
}
function render(s:View,id:string,admin:boolean,history=false){
    const e=escapeText;
    const phase=s.phase, reg=phase==='REGISTRATION', cut=phase==='CUT';
    const key=s.n+' '+s.rev;
    let html='<h2>Season '+s.n+' · '+e(phase.replace(/_/g,' '))+'</h2>';
    if(history){
        const last=phase==='COMPLETE'?s.n:s.n-1;
        return frame('<h2>Tournament history</h2>'+(last?Array.from({length:last},(_,i)=>button('ogstats kos '+(last-i),'Season '+(last-i))).join(' '):'<p>No completed OG seasons yet.</p>'));
    }
    html+='<p>Gen 4 Singles · Best of one · Two round robins · Top two seeds earn byes</p>';
    if(s.places.length)html+='<div class="infobox"><h2>Champion · '+e(s.places[0])+'</h2>'+s.places.map((x,i)=>(i+1)+'. '+e(x)).join(' · ')+'</div>';
    const inv=pgInviteCurrent(id);
    html+=pgInviteControls(id);
    if(inv?.selections&&!inv.ready&&!inv.selections.has(id)){
        const size=s.phase==='PLAYOFFS'?9:12;
        html+=button('ogpick battle '+size+' '+inv.token,'Check battle team');
    }
    if(reg||cut){
        html+='<div class="infobox"><h3>'+(reg?'Register your 12 Pokémon':'Choose your final nine')+'</h3><p>'+
            (reg?'Builds lock at launch. Held items and order may change between battles.':
            'Keep nine of your original builds. Playoffs start automatically once all cuts and seeds are confirmed.')+
            '</p><p>'+button('ogpick '+(cut?'cut 9 ':'save 12 ')+s.n,(cut?'Submit playoff nine':'Submit roster'))+
            ' · '+(cut?s.cut:s.saved).length+'/6 submitted</p></div>';
    }
    if(s.roster.length)html+='<h3>Your private roster</h3><p>'+s.roster.map(x=>{
        const mon=Dex.species.get(x);
        return '<psicon pokemon="'+e(x)+'" /> '+e(mon.exists?mon.name:x);
    }).join(' &nbsp; ')+'</p>';
    if(!reg)html+='<p>Preview all '+(phase==='PLAYOFFS'||phase==='COMPLETE'?9:12)+' Pokémon, then privately choose six. Items may change.</p>';
    if(!reg&&!cut){
        const mine=s.games.filter(g=>[g.player1,g.player2].includes(id)&&['AVAILABLE','IN_PROGRESS'].includes(g.status));
        if(mine.length)html+='<h3>Your matches</h3>'+table(['Round','Opponent','Action'],mine.map(g=>{
            const other=g.player1===id?g.player2:g.player1;
            const busy=s.games.some(x=>x.status==='IN_PROGRESS'&&[x.player1,x.player2].some(p=>p===id||p===other));
            const u=Users.getExact(other);
            const action=g.status==='IN_PROGRESS'?'In progress':busy||inv?'Busy':u&&pgInviteOnline(u,other)?pgInviteButton('send '+g.id,'Challenge'):'Offline';
            return [g.stage==='REGULAR'?g.round:e(g.id.split('-')[1]),e(other),action];
        }));
    }
    html+='<h3>'+(reg?'Registration':'Regular season standings')+'</h3>'+table(
        reg?['Coach','Registered']:['Seed','Coach','W–L','H2H','KO diff','KOs','Cut'],
        s.ranks.map(p=>reg?[e(p.id),s.saved.includes(p.id)?'12/12':'Pending']:
            [p.rank,e(p.id),p.wins+'–'+p.losses,p.h2h,p.diff,p.ko,s.cut.includes(p.id)?'9/9':'—']));
    if(!reg)html+='<p>Ties use head-to-head wins among tied coaches, then KO differential, then total KOs.</p>';
    if(cut&&s.ranks.some((p,i)=>p.rank!==i+1)){
        html+='<p>Exact tie. The organizer must enter the final order after a tiebreaker.</p>';
        if(admin)html+='<p>Use /ogseed '+key+' '+s.ranks.map(p=>e(p.id)).join(',')+' in chat. Reorder tied coaches only.</p>';
    }
    if(admin){
        html+='<h3>Administration</h3>';
        if(reg)html+=s.saved.length===6?button('og confirm launch '+key,'Lock all 72 builds and start'):'Waiting for all six registrations.';
        if(phase==='COMPLETE')html+=button('og confirm next '+key,'Open next season');
        for(const g of s.games)if(g.battle){
            html+='<p>'+e(g.id)+' · '+e(g.battle)+' '+button('og review '+key+' '+g.id+' '+g.battle,'Review interrupted battle')+'</p>';
            if(pgPendingResults.has(g.battle))html+=button('og retry '+g.battle,'Retry saved result');
        }
    }
    for(const stage of ['PLAYOFF','REGULAR']){
        const games=s.games.filter(g=>g.stage===stage);
        if(!games.length)continue;
        html+='<h3>'+(stage==='REGULAR'?'Regular season':'Playoffs')+' · '+games.filter(g=>g.winner).length+'/'+(stage==='REGULAR'?30:7)+'</h3>'+
            table(['Round','Coach 1','Coach 2','Score','Winner'],games.map(g=>[stage==='REGULAR'?g.round:e(g.id.split('-')[1]),
                e(g.player1),e(g.player2),g.score?g.score.join('–'):e(g.status.replace(/_/g,' ')),e(g.winner||'—')]));
    }
    return frame(html);
}
async function loadDraft(user:User,connection:Connection,mode=''){
    const id=user.id,ticket={};
    tickets.set(connection,ticket);
    if(!pgInviteOnline(user,id)||connection.user!==user)return frame('<p>Sign in to your coach account.</p>');
    const admin=user.can('bypassall');
    try{
        const s=await pgRoomAPI('og_view',{actorId:id,adminVerified:admin}) as unknown as View;
        if(tickets.get(connection)!==ticket||!allowed(user,connection,id)||admin!==user.can('bypassall'))return;
        if(!s.ok)return frame('<p>'+escapeText(s.reason||'Check OG setup.')+'</p>');
        return render(s,id,admin,mode==='history');
    }catch{return frame('<p>OG unavailable. Refresh to retry.</p>');}
}
export const pages: Chat.PageTable={
    async pokeguysog(query,user,connection){this.title=title;return await loadDraft(user,connection);},
};
function show(c:Connection,html:string){c.send('>view-'+PAGE+'\n|pagehtml|'+html);}
async function writeOG(user:User,c:Connection,op:string,fields:Record<string,unknown>){
    const actorId=user.id;
    if(!allowed(user,c,actorId))return;
    try{
        const res=await pgRoomAPI('og_'+op,{...fields,actorId,adminVerified:user.can('bypassall')});
        if(!allowed(user,c,actorId))return;
        if(res.ok!==true)return c.send('|popup|'+String(res.reason||'Refresh and try again.'));
        await pgInviteRefresh(user,c);
    }catch{if(allowed(user,c,actorId))c.send('|popup|Save unconfirmed. Refresh before trying again.');}
}
export const commands:Chat.ChatCommands={
    async og(target,room,user,c){
        const id=user.id;
        if(!allowed(user,c,id))return this.errorReply('Open /join view-pokeguysog first.');
        if(!target||target==='history'){
            const html=await loadDraft(user,c,target);
            if(html&&allowed(user,c,id))show(c,html);
            return;
        }
        this.checkCan('bypassall');
        const [cmd,a,b,d,f,h,k]=target.split(' ');
        if(cmd==='retry'&&pgPendingResults.has(a)){
            await pgSendResult(pgPendingResults.get(a)!);
            return pgInviteRefresh(user,c);
        }
        if(cmd==='review'){
            const battle=Rooms.get(f as RoomID)?.battle;
            if(battle&&!battle.ended)return this.errorReply('The battle is still running.');
            const s=await pgRoomAPI('og_view',{actorId:id,adminVerified:true}) as unknown as View;
            const game=s.games?.find(g=>g.id===d&&g.battle===f);
            if(!game||!allowed(user,c,id)||!user.can('bypassall'))return;
            const prefix='og confirm review '+s.n+' '+s.rev+' '+d+' '+f+' ';
            show(c,frame('<p>Verify the result before resolving '+escapeText(d)+'. Only use replay if no result should count.</p>'+
                button(prefix+'REPLAY','Reopen fixture')+[game.player1,game.player2].map(x=>'<p>'+escapeText(x)+' wins '+
                Array.from({length:6},(_,i)=>button(prefix+x+','+i,'6–'+i)).join(' ')+'</p>').join('')));
            return;
        }
        if(!['launch','next','review'].includes(a))return;
        if(cmd==='confirm'){
            const action=target.slice(8);
            show(c,frame('<h3>Confirm '+escapeText(action)+'</h3><p>This changes the official tournament.</p>'+button('og apply '+action,'Confirm')+' '+button('og','Cancel')));return;
        }
        if(cmd!=='apply')return;
        if(a==='review'){
            const battle=Rooms.get(h as RoomID)?.battle;
            if(battle&&!battle.ended)return this.errorReply('Battle still active.');
            const [winner,score]=k.split(',');
            return writeOG(user,c,a,{n:Number(b),rev:Number(d),matchId:f,battleId:h,decision:k==='REPLAY'?'REPLAY':'NORMAL',winner,loserKO:Number(score)});
        }
        return writeOG(user,c,a,{n:Number(b),rev:Number(d)});
    },
    async ogseed(target,room,user,c){
        this.checkCan('bypassall');
        const [n,rev,order]=target.split(' ');
        if(order)return writeOG(user,c,'seed',{n:Number(n),rev:Number(rev),order:order.split(',')});
    },
    async ogsubmit(target,room,user,c){
        if(!allowed(user,c,user.id))return;
        const [op,n,packed]=target.split(' ');
        if(!['save','cut'].includes(op)||!packed||target.length>60000)return;
        try{
            const team=validateDraftTeam(decodeURIComponent(packed));
            return writeOG(user,c,op,{n:Number(n),team});
        }catch(e){return this.errorReply(e instanceof Error?e.message:'Invalid team');}
    },
    ogpick(){return this.errorReply('Refresh the updated PokeGuys client to select a team.');},
    async ogstats(target,room,user,c){
        const id=user.id;
        if(!allowed(user,c,id))return;
        const [key,n]=target.trim().split(' '),sort=(key||'kos') as PgLeaderSort;
        if(!pgLeaderSort.includes(sort))return;
        const ticket={};tickets.set(c,ticket);
        try{
            const data=await pgRoomAPI('og_stats',{actorId:id,n:Number(n)||0}) as unknown as PgLiveStats & {places:string[]};
            if(!allowed(user,c,id)||tickets.get(c)!==ticket)return;
            show(c,frame((data.places?.length?'<p>Final order · '+data.places.map(escapeText).join(' · ')+'</p>':'')+pgLiveView(data,id,sort)));
        }catch{if(allowed(user,c,id))this.errorReply('OG statistics unavailable.');}
    },
    async oghealth(target,room,user){
        this.checkCan('bypassall');pgRoomFormat();
        const v=await pgRoomAPI('og_view',{actorId:user.id,adminVerified:true}) as unknown as View;
        if(!v.ok||v.ranks.length!==6)return this.errorReply('Check OG deployment, setup and coach account.');
        this.sendReply('OG connected · Season '+v.n+' · '+v.phase+' · 6 coaches · 12/9 pick 6. No writes.');
    },
};
export const handlers={
    onRoomClose(id:string,user:User,c:Connection,page:boolean){if(page&&id.replace(/^view-/,'')===PAGE)tickets.delete(c);},
    onRename(user:User,oldID:ID,newID:ID){
        if(oldID!==newID)for(const c of user.connections){
            tickets.delete(c);
            if(c.openPages?.has(PAGE))show(c,frame('<p>Refreshing account…</p>'));
        }
    },
    onBattleEnd:pgOfficialEnd,
};
type DraftInvitation = {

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
    return '<button class="button" name="send" value="/oginvite ' +
        escapeText(action) + '">' + escapeText(label) + '</button>';
}

function pgInviteControls(actor: string) {
    const inv = pgInviteCurrent(actor);
    if (!inv) return '';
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
            'Team received. Waiting for the other coach.' : 'Choose your roster below and click Check Battle Team.';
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
        body: JSON.stringify({action: teams ? 'og_team_check' : 'og_challenge_check', ...teams, season: SEASON, actorId, matchId, secret}),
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
    const format = Dex.formats.get('gen4pokeguysog');
    const rules = Dex.formats.getRuleTable(format);
    if (!format.exists || format.mod !== 'gen4' || format.gameType !== 'singles' ||
        rules.minTeamSize !== 9 || rules.maxTeamSize !== 12 || rules.pickedTeamSize !== 6 ||
        rules.valueRules.has('bestof') || typeof Rooms.global.prepBattleRoom !== 'function' ||
        typeof Rooms.createBattle !== 'function') throw new Error('OG format unavailable');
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

    const finish = (message: string) => {
        pgInviteDrop(inv);
        pgRoomNotify(inv, message);
    };
    const available = () => pgInviteCurrent(inv.from) === inv && pgInviteCurrent(inv.to) === inv &&
        !Rooms.global.lockdown && !inv.sender.battleSettings.special && !inv.recipient.battleSettings.special;
    const left = inv.packed?.get(inv.from);
    const right = inv.packed?.get(inv.to);
    if (!left || !right || !available() || !inv.ready?.has(inv.from) || !inv.ready.has(inv.to)) {
        return finish('OG start cancelled before reservation. Refresh and challenge again.');
    }
    let review = 'Could not prepare the OG battle. Refresh and challenge again.';
    try {
        const format = pgRoomFormat();
        const firstTeam = validateDraftTeam(left);
        const secondTeam = validateDraftTeam(right);
        const roomid = Rooms.global.prepBattleRoom(format);
        if (!/^battle-gen4pokeguysog-[0-9]+$/.test(roomid) || Rooms.rooms.has(roomid)) {
            return finish('Cannot allocate a new OG room. Contact the organizer.');
        }
        const ids = {matchId: inv.match, battleId: roomid};
        review = 'Start needs organizer review. Do not retry. Match ' + inv.match + ' / ' + roomid;
        const saved = await pgRoomAPI('og_reserve', {
            ...ids, actorId: inv.from, opponent: inv.to, firstTeam, secondTeam,
        });
        if (saved.ok !== true || saved.reserved !== true || saved.season !== SEASON ||
            saved.matchId !== inv.match || saved.battleId !== roomid || typeof saved.ticket !== 'string' ||
            !/^[a-f0-9-]{36}$/i.test(saved.ticket)) return finish(review);
        const release = async () => {
            const result = await pgRoomAPI('og_start_failed', {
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
    async ogbattlecheck(target, room, user, connection) {
        const actor = user.id;
        if (connection.user !== user || !connection.openPages?.has(PAGE) || !pgInviteOnline(user, actor)) return;
        const reply = (msg: string) => connection.send('|popup|' + msg);
        const inv = pgInviteCurrent(actor);
        const split = target.indexOf(' ');
        if (!inv?.selections || split < 1 || target.slice(0, split) !== inv.token || target.length > 60100) {
            return reply('Team check unavailable. Refresh the OG page.');
        }
        if (inv.checking || inv.selections.has(actor)) return reply('Team already received.');
        if (Date.now() - (pgLastRequest.get(user) || 0) < 1000) return reply('Please wait a second and try again.');
        pgLastRequest.set(user, Date.now());
        try {
            const packed = decodeURIComponent(target.slice(split + 1));
            const team = Teams.unpack(packed);
            if (!team || ![9,12].includes(team.length) || !inv.packed) throw new Error('Invalid team');
            const problems = new TeamValidator('gen4pokeguysog').validateTeam(team);
            if (problems?.length) throw new Error('Invalid team');
            const canonical = Teams.pack(team);
            inv.selections.set(actor, validateDraftTeam(canonical));
            inv.packed.set(actor, canonical);
        } catch {
            return reply('Select a legal Gen 4 OG roster and check your held items.');
        }
        const firstTeam = inv.selections.get(inv.from);
        const secondTeam = inv.selections.get(inv.to);
        if (!firstTeam || !secondTeam) return reply('Team received privately. Waiting for the other coach.');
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
                return pgRoomNotify(inv, 'Both registered teams verified. Refresh OG Tournament and click Ready for official battle within two minutes.');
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
    async oginvite(target, room, user, connection) {
        const actor = user.id;
        const active = () => connection.user === user && connection.openPages?.has(PAGE) &&
            pgInviteOnline(user, actor);
        if (!active()) return this.errorReply('Sign in and open the OG Tournament page first.');
        const [verb, arg, extra] = target.trim().split(/\s+/);
        if (extra || !['ready', 'teamcheck', 'leave', 'check', 'send', 'accept', 'decline', 'cancel'].includes(verb)) {
            return this.errorReply('Refresh the OG Tournament page.');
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
            return pgStartOfficial(inv);
        }
        if (verb === 'leave') {
            if (!inv?.selections || inv.token !== arg) return reply('Refresh the OG page.');
            pgInviteDrop(inv);
            inv.sender.popup('Private team check cancelled.');
            inv.recipient.popup('Private team check cancelled.');
            return pgInviteRefresh(user, connection);
        }
        if (inv?.selections && verb !== 'teamcheck') return reply('Refresh the OG page.');
        if (verb === 'decline' || verb === 'cancel') {
            if (!inv || inv.token !== arg || (verb === 'cancel' ? inv.from : inv.to) !== actor) {
                return reply('That invitation is no longer available. Refresh the page.');
            }
            pgInviteDrop(inv);
            const message = verb === 'cancel' ? 'OG invitation cancelled.' : 'OG invitation declined.';
            inv.sender.popup(message);
            inv.recipient.popup(message);
            return pgInviteRefresh(user, connection);
        }
        if (verb === 'accept' && (!inv || inv.to !== actor || inv.token !== arg || inv.checking)) {
            return reply('This invitation is unavailable or already being checked.');
        }
        if (verb === 'send' && (inv || !arg || !/^OG[0-9]+-[a-zA-Z0-9_-]{1,150}$/.test(arg))) {
            return reply('Check your pending invitation or refresh your fixtures.');
        }
        if (pgLookingUp.has(actor) || Date.now() - (pgLastRequest.get(user) || 0) < 2500) {
            return reply('Please wait a moment before trying again.');
        }
        pgLastRequest.set(user, Date.now());
        pgLookingUp.add(actor);
        try {
            if (verb === 'teamcheck') {
                const probe = await pgInviteCheck(actor, 'OG1-probe', {});
                return reply(!probe.ok && probe.reason === 'PHASE' ?
                    'Team API connected. Team selection is closed in this phase. No team sent.' :
                    'Accept a challenge and refresh the OG page first. No team sent.');
            }
            if (verb === 'check') {
                const probe = await pgInviteCheck(actor, 'OG1-probe');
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
                    'OG invitation accepted. Refresh OG Tournament, select your roster and click Check Battle Team within three minutes. Refresh after verification to confirm Ready.' :
                    'The fixture is no longer eligible. Refresh the OG Tournament page.';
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
                recipient.popup(actor + ' sent a OG Tournament invitation. Open or refresh OG Tournament to respond within two minutes. Both coaches must confirm Ready to start.');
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
type PgOfficialBattle = import('../room-battle').RoomBattle;
type PgResultRef = {
    matchId: string; battleId: string; p1: string; p2: string;
    voluntaryLoser?: string;
};
type PgEndEvent = {
    stats?: unknown;
    matchId: string; battleId: string; p1: string; p2: string;
    format: string; winner: string; winnerLeft: number; type: 'FORFEIT' | 'NORMAL';
};

const pgOfficialRooms = new WeakMap<PgOfficialBattle, PgResultRef>();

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
    pgOfficialRooms.set(battle, ref); pgPracticeClock.set(battle, Date.now());
}

function pgResultEvent(
    ref: PgResultRef, format: string, roomid: string, players: string[], winner: string,
    endType: string, score: number[] | null
): PgEndEvent | null {
    if (format !== 'gen4pokeguysog' || roomid !== ref.battleId ||
        !/^battle-gen4pokeguysog-[0-9]+$/.test(roomid) || (ref.matchId !== 'Practice' && !/^OG[0-9]+-[a-zA-Z0-9_-]{1,150}$/.test(ref.matchId)) ||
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
        const result = await pgRoomAPI('og_result', {...event});
        saved = result.ok === true && result.matchId === event.matchId &&
            result.battleId === id && typeof result.alreadyRecorded === 'boolean';
    } catch {
        // An uncertain response can be reconciled by resending only the same immutable event.
    } finally {
        pgResultSending.delete(id);
    }
    if (saved) {
        pgPendingResults.delete(id);
        pgResultNotice(event, 'OG result recorded. ' + event.winner + ' won 6–' +
            (6 - event.winnerLeft) + '. Refresh OG Tournament for standings.');
    } else {
        pgPendingResults.set(id, event);
        console.warn('[OG] Unconfirmed result', event.matchId, id, event.winner, event.type, event.winnerLeft);
        pgResultNotice(event, 'Result unconfirmed. Contact the organizer with ' + id + '. Do not replay the match.');
    }
    return saved;
}

function pgOfficialEnd(battle: PgOfficialBattle, winner: ID, players: ID[]) {
    const ref = pgOfficialRooms.get(battle);
    if (!ref) return;
    pgOfficialRooms.delete(battle);
    const event = pgResultEvent(ref, battle.format, battle.roomid, players, winner, battle.endType, battle.score);
    if (!event) {
        
        console.warn('[OG] Review required', ref.matchId, ref.battleId, battle.endType);
        pgResultNotice(ref, 'Result requires organizer review. Keep the replay for ' + ref.battleId + '.');
        return;
    }
    try {
        event.stats = pgCaptureStats(battle,event);
        if (!event.stats) console.warn('[OG] Exact stats unavailable', event.battleId);
    } catch {
        console.warn('[OG] Stats capture skipped', event.battleId);
    }
    void pgSendResult(Object.freeze(event));
}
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
    return {turn:m.turn,seconds:m.seconds,sides};
}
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
    if (!data.ok || !Number.isSafeInteger(data.season) || data.coaches.length!==6 ||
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
    let html='<h2>Season '+data.season+' · Statistics</h2><p>Regular season '+data.regular+'/30 · Playoffs '+data.playoffs+'/7</p>';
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
        html+='<p>Leaderboard unavailable. Check the OG Apps Script deployment.</p>';
    } else if (!data.pokemon.length) {
        html+='<p>Rankings will appear after the first verified official battle with recorded stats.</p>';
    } else {
        const labels={kos:'Direct KOs',damage:'Damage',games:'Appearances',wins:'Wins'};
        const list=data.pokemon.slice().sort((a,b)=>b[sort]-a[sort] ||
            a.species.localeCompare(b.species) || a.coach.localeCompare(b.coach));
        html+='<p>Rank by '+pgLeaderSort.map(k=>k===sort?'<strong>'+labels[k]+'</strong>':
            '<button class="button" name="send" value="/ogstats '+k+' '+data.season+'">'+labels[k]+'</button>').join(' · ')+'</p>'+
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
                return [stage==='REGULAR'?'Round '+g.round:g.id.split('-')[1],g.winner,
                    g.score[i]+'–'+g.score[1-i],i===0?g.second:g.first,g.type==='FORFEIT'?'Forfeit':'Played',
                    s?s.turns:'—',s?time(s.seconds):'—',s?num(s.hpLost[1-i]):'—',s?num(s.hpLost[i]):'—'];
            }));
    }
    return html+'<p>Match HP totals are shown from the winner’s perspective.</p>';
}

10:30:11 PM	Notice	Execution started
9:30:16 PM	Info	OG simulation passed | 30 regular + 7 playoffs | Six placements | Duplicate results ignored
9:30:17 PM	Info	OG PASS | Season 1 | REGISTRATION | 6 coaches | Auction records unchanged
10:30:14 PM	Notice	Execution completed

