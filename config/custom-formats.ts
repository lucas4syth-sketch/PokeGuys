// OG Tournament only. All forms count by base species. Maximum two per roster.
const ogRestrictedPokemon = new Set([
    'Aerodactyl',
    'Articuno',
    'Azelf',
    'Blissey',
    'Breloom',
    'Chansey',
    'Clefable',
    'Dragonite',
    'Empoleon',
    'Entei',
    'Flygon',
    'Gengar',
    'Gliscor',
    'Gyarados',
    'Heracross',
    'Hippowdon',
    'Infernape',
    'Kingdra',
    'Lucario',
    'Machamp',
    'Mesprit',
    'Metagross',
    'Moltres',
    'Porygon-Z',
    'Raikou',
    'Regice',
    'Regirock',
    'Registeel',
    'Rotom',
    'Scizor',
    'Skarmory',
    'Starmie',
    'Suicune',
    'Swampert',
    'Togekiss',
    'Uxie',
    'Weavile',
    'Wobbuffet',
    'Zapdos',
]);

const restrictedPokemon = new Set([
    'Suicune',
    'Dragonite',
    'Blissey',
    'Gyarados',
    'Entei',
    'Gengar',
    'Scizor',
    'Swampert',
    'Empoleon',
    'Infernape',
    'Aerodactyl',
    'Kingdra',
    'Starmie',
    'Zapdos',
    'Articuno',
    'Moltres',
    'Togekiss',
    'Skarmory',
    'Breloom',
    'Gliscor',
    'Flygon',
    'Porygon-Z',
    'Roserade',
    'Raikou',
    'Lucario',
    'Rotom',
    'Heracross',
    'Regirock',
    'Registeel',
    'Regice',
    'Azelf',
    'Uxie',
    'Mesprit',
    'Wobbuffet',
    'Machamp',
    'Metagross',
    'Weavile',
    'Clefable',
    'Venusaur',
]);

const hardBannedPokemon = new Set([
    'Tyranitar',
    'Hippowdon',
    'Chansey',
]);

const specialBoostingMoves = new Set([
    'bellydrum',
    'acupressure',
    'curse',
    'stockpile',
    'charge',
]);

function hasPositiveBoost(boosts?: object) {
    return Object.values(boosts || {}).some(
        value => Number(value) > 0
    );
}

export const Formats: import('../sim/dex-formats').FormatList = [
    {
        section: "PokeGuys",
        column: 1,
    },

    // ==========================================
    // POKEGUYS SINGLES
    // ==========================================

    {
        name: "[Gen 4] PokeGuys Singles",
        desc: "Official PokeGuys league. Bring 9, Pick 6.",
        mod: 'gen4',
        gameType: 'singles',
        searchShow: true,
        challengeShow: true,
        tournamentShow: true,

        ruleset: [
            'Obtainable',
            'Min Team Size = 9',
            'Max Team Size = 9',
            'Picked Team Size = 6',
            'Min Level = 100',
            'Max Level = 100',
            'Default Level = 100',
            'Species Clause',
            'Item Clause = 1',
            'HP Percentage Mod',
            'Cancel Mod',
            'Endless Battle Clause',
        ],

        // Species-only team preview.
        // No moves, abilities, items or stats.
        onTeamPreview() {
            this.add('clearpoke');

            for (const pokemon of this.getAllPokemon()) {
                this.add(
                    'poke',
                    pokemon.side.id,
                    pokemon.species.name,
                    ''
                );
            }

            this.makeRequest('teampreview');
        },

        // Validate the entire nine-Pokemon roster.
        onValidateTeam(team) {
            const problems: string[] = [];
            const restricted: string[] = [];

            for (const set of team) {
                const species = this.dex.species.get(set.species);
                const base = species.baseSpecies;

                // Generation IV eligibility.
                if (!species.exists || species.gen > 4) {
                    problems.push(
                        `${set.species} does not exist in Generation IV.`
                    );
                    continue;
                }

                // Restricted Pokemon override tier
                // and Legendary classifications.
                if (restrictedPokemon.has(base)) {
                    restricted.push(species.name);
                } else if (
                    hardBannedPokemon.has(base) ||
                    species.tier === 'Uber' ||
                    species.tier === 'AG' ||
                    species.tags.includes('Mythical') ||
                    species.tags.includes('Sub-Legendary') ||
                    species.tags.includes('Restricted Legendary')
                ) {
                    problems.push(
                        `${species.name} is banned in PokeGuys Singles.`
                    );
                }

                const moves = set.moves.map(
                    move => this.dex.moves.get(move)
                );

                const moveIds = moves.map(move => move.id);

                // Ban every Hidden Power variant.
                if (moveIds.some(id => id.startsWith('hiddenpower'))) {
                    problems.push(
                        `${species.name} cannot use Hidden Power.`
                    );
                }

                const hasBatonPass = moveIds.includes('batonpass');
                const hasDoubleTeam = moveIds.includes('doubleteam');
                const hasSpore = moveIds.includes('spore');

                // Baton Pass + Double Team restriction.
                if (hasBatonPass && hasDoubleTeam) {
                    problems.push(
                        `${species.name} cannot have both Baton Pass and Double Team.`
                    );
                }

                // Smeargle restriction.
                if (
                    base === 'Smeargle' &&
                    hasBatonPass &&
                    hasSpore
                ) {
                    const hasStatBoostingMove = moves.some(move => {
                        return (
                            specialBoostingMoves.has(move.id) ||
                            (
                                move.target === 'self' &&
                                hasPositiveBoost(move.boosts)
                            ) ||
                            hasPositiveBoost(move.self?.boosts) ||
                            hasPositiveBoost(move.secondary?.self?.boosts) ||
                            (move.secondaries || []).some(
                                effect => hasPositiveBoost(effect.self?.boosts)
                            )
                        );
                    });

                    if (hasStatBoostingMove) {
                        problems.push(
                            'Smeargle cannot combine Baton Pass, Spore and a stat-increasing move.'
                        );
                    }
                }
            }

            // Maximum two restricted Pokemon
            // across the entire roster.
            if (restricted.length > 2) {
                problems.push(
                    `PokeGuys Singles allows a maximum of two restricted Pokemon per roster. You have ${restricted.length}: ${restricted.join(', ')}.`
                );
            }

            return problems;
        },
    },
    // OG Tournament only. Unlisted, unrated.
    {
        name: "[Gen 4] PokeGuys OG",
        desc: "Official PokeGuys league. Bring 12 or 9, Pick 6.",
        mod: 'gen4',
        gameType: 'singles',
        searchShow: false,
        challengeShow: false,
        tournamentShow: false,

        rated: false,
        ruleset: [
            'Obtainable',
            'Min Team Size = 9',
            'Max Team Size = 12',
            'Picked Team Size = 6',
            'Min Level = 100',
            'Max Level = 100',
            'Default Level = 100',
            'Species Clause',
            'Item Clause = 1',
            'HP Percentage Mod',
            'Cancel Mod',
            'Endless Battle Clause',
        ],

        // Species-only team preview.
        // No moves, abilities, items or stats.
        onTeamPreview() {
            this.add('clearpoke');

            for (const pokemon of this.getAllPokemon()) {
                this.add(
                    'poke',
                    pokemon.side.id,
                    pokemon.species.name,
                    ''
                );
            }

            this.makeRequest('teampreview');
        },

        // Validate the entire OG roster.
        onValidateTeam(team) {
            const problems: string[] = [];
            if (![9, 12].includes(team.length)) problems.push('OG requires 12 Pokémon or a playoff nine.');
            const restricted: string[] = [];

            for (const set of team) {
                const species = this.dex.species.get(set.species);
                const base = species.baseSpecies;

                // Generation IV eligibility.
                if (!species.exists || species.gen > 4) {
                    problems.push(
                        `${set.species} does not exist in Generation IV.`
                    );
                    continue;
                }

                // Restricted Pokemon override tier
                // and Legendary classifications.
                if (ogRestrictedPokemon.has(base)) {
                    restricted.push(species.name);
                } else if (
                    base === 'Tyranitar' ||
                    species.tier === 'Uber' ||
                    species.tier === 'AG' ||
                    species.tags.includes('Mythical') ||
                    species.tags.includes('Sub-Legendary') ||
                    species.tags.includes('Restricted Legendary')
                ) {
                    problems.push(
                        `${species.name} is banned in PokeGuys OG.`
                    );
                }

                const moves = set.moves.map(
                    move => this.dex.moves.get(move)
                );

                const moveIds = moves.map(move => move.id);

                // Ban every Hidden Power variant.
                if (moveIds.some(id => id.startsWith('hiddenpower'))) {
                    problems.push(
                        `${species.name} cannot use Hidden Power.`
                    );
                }

                const hasBatonPass = moveIds.includes('batonpass');
                const hasDoubleTeam = moveIds.includes('doubleteam');
                const hasSpore = moveIds.includes('spore');

                // Baton Pass + Double Team restriction.
                if (hasBatonPass && hasDoubleTeam) {
                    problems.push(
                        `${species.name} cannot have both Baton Pass and Double Team.`
                    );
                }

                // Smeargle restriction.
                if (
                    base === 'Smeargle' &&
                    hasBatonPass &&
                    hasSpore
                ) {
                    const hasStatBoostingMove = moves.some(move => {
                        return (
                            specialBoostingMoves.has(move.id) ||
                            (
                                move.target === 'self' &&
                                hasPositiveBoost(move.boosts)
                            ) ||
                            hasPositiveBoost(move.self?.boosts) ||
                            hasPositiveBoost(move.secondary?.self?.boosts) ||
                            (move.secondaries || []).some(
                                effect => hasPositiveBoost(effect.self?.boosts)
                            )
                        );
                    });

                    if (hasStatBoostingMove) {
                        problems.push(
                            'Smeargle cannot combine Baton Pass, Spore and a stat-increasing move.'
                        );
                    }
                }
            }

            // Maximum two restricted Pokemon
            // across the entire roster.
            if (restricted.length > 2) {
                problems.push(
                    `PokeGuys OG allows a maximum of two restricted Pokemon per roster. You have ${restricted.length}: ${restricted.join(', ')}.`
                );
            }

            return problems;
        },
    },
    // ==========================================
    // POKEGUYS DRAFT
    // ==========================================

    {
        name: "[Gen 4] PokeGuys Draft",
        desc: "Official PokeGuys Auction Tournament. Bring 9, Pick 6.",
        mod: 'gen4',
        gameType: 'singles',

        searchShow: false,
        challengeShow: false,
        tournamentShow: false,
        rated: false,

        ruleset: [
            'Obtainable',
            'Min Team Size = 9',
            'Max Team Size = 9',
            'Picked Team Size = 6',
            'Min Level = 100',
            'Max Level = 100',
            'Default Level = 100',
            'Species Clause',
            'Item Clause = 1',
            'HP Percentage Mod',
            'Cancel Mod',
            'Endless Battle Clause',
        ],

        onTeamPreview() {
            this.add('clearpoke');

            for (const pokemon of this.getAllPokemon()) {
                this.add(
                    'poke',
                    pokemon.side.id,
                    pokemon.species.name,
                    ''
                );
            }

            this.makeRequest('teampreview');
        },

        onValidateTeam(team) {
            const problems: string[] = [];

            for (const set of team) {
                const species = this.dex.species.get(set.species);
                const base = species.baseSpecies;

                if (!species.exists || species.gen > 4) {
                    problems.push(
                        `${set.species} does not exist in Generation IV.`
                    );
                    continue;
                }

                const moves = set.moves.map(
                    move => this.dex.moves.get(move)
                );

                const moveIds = moves.map(move => move.id);

                if (moveIds.some(id => id.startsWith('hiddenpower'))) {
                    problems.push(
                        `${species.name} cannot use Hidden Power.`
                    );
                }

                const hasBatonPass = moveIds.includes('batonpass');
                const hasDoubleTeam = moveIds.includes('doubleteam');
                const hasSpore = moveIds.includes('spore');

                if (hasBatonPass && hasDoubleTeam) {
                    problems.push(
                        `${species.name} cannot have both Baton Pass and Double Team.`
                    );
                }

                if (
                    base === 'Smeargle' &&
                    hasBatonPass &&
                    hasSpore
                ) {
                    const hasStatBoostingMove = moves.some(move => {
                        return (
                            specialBoostingMoves.has(move.id) ||
                            (
                                move.target === 'self' &&
                                hasPositiveBoost(move.boosts)
                            ) ||
                            hasPositiveBoost(move.self?.boosts) ||
                            hasPositiveBoost(move.secondary?.self?.boosts) ||
                            (move.secondaries || []).some(
                                effect => hasPositiveBoost(effect.self?.boosts)
                            )
                        );
                    });

                    if (hasStatBoostingMove) {
                        problems.push(
                            'Smeargle cannot combine Baton Pass, Spore and a stat-increasing move.'
                        );
                    }
                }
            }

            return problems;
        },
    },
    // ==========================================
    // POKEGUYS RANDOMS
    // ==========================================

    {
        name: "[Gen 4] PokeGuys Randoms",
        desc: "Randomly generated Generation IV teams.",
        mod: 'gen4',
        gameType: 'singles',
        team: 'random',
        searchShow: true,
        challengeShow: true,
        tournamentShow: true,

        ruleset: [
            '[Gen 4] Random Battle',
        ],
    },

    // ==========================================
    // POKEGUYS NO RULES
    // ==========================================

    {
        name: "[Gen 4] PokeGuys No Rules",
        desc: "Generation IV battles without competitive bans.",
        mod: 'gen4',
        gameType: 'singles',
        searchShow: true,
        challengeShow: true,
        tournamentShow: true,

        ruleset: [
            'Obtainable',
            'Min Team Size = 6',
            'Max Team Size = 6',
            'Min Level = 100',
            'Max Level = 100',
            'Default Level = 100',
            'HP Percentage Mod',
            'Cancel Mod',
            'Endless Battle Clause',
        ],
    },
];

10:30:11 PM	Notice	Execution started
9:30:16 PM	Info	OG simulation passed | 30 regular + 7 playoffs | Six placements | Duplicate results ignored
9:30:17 PM	Info	OG PASS | Season 1 | REGISTRATION | 6 coaches | Auction records unchanged
10:30:14 PM	Notice	Execution completed

