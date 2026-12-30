//! Acha a melhor forma de montar a mesa: todas as pedras que já estão nela mais as que der da mão.
//!
//! Programação dinâmica número a número e naipe a naipe. O estado é o tamanho das sequências abertas
//! (até duas por naipe, contando até 3), quantas pedras do número atual foram para trincas e quadras e
//! quantos curingas já saíram. Como só isso importa para o futuro, basta guardar o melhor de cada estado.

use crate::tiles::*;
use std::collections::HashMap;
use std::hash::{BuildHasherDefault, Hasher};

/// As chaves são inteiros pequenos nossos: uma multiplicação basta para espalhá-las.
#[derive(Default)]
struct Quick(u64);
impl Hasher for Quick {
    fn write(&mut self, _: &[u8]) {
        unreachable!()
    }
    fn write_u32(&mut self, n: u32) {
        self.0 = (n as u64).wrapping_mul(0x9E37_79B9_7F4A_7C15);
        self.0 ^= self.0 >> 32;
    }
    fn finish(&self) -> u64 {
        self.0
    }
}

/// Quanto vale pôr na mesa cada pedra da mão.
#[derive(Clone, Copy)]
pub struct Weights {
    pub tile: i32,
    pub per_number: i32,
    pub joker: i32,
    /// Pontos do número que o curinga representa.
    pub joker_number: i32,
}

/// O maior número de pedras; no empate, as mais altas.
pub const MOST: Weights = Weights { tile: 1000, per_number: 1, joker: 1000, joker_number: 0 };
/// Igual, mas só gasta o curinga se ele puser pelo menos mais duas pedras na mesa.
pub const THRIFTY: Weights = Weights { joker: -1500, ..MOST };
/// Mais pontos, para a abertura.
pub const POINTS: Weights = Weights { tile: 0, per_number: 1, joker: 0, joker_number: 1 };

pub struct Plan {
    pub sets: Vec<Set>,
    pub score: i32,
}

#[derive(Clone, Copy, Default)]
struct Choice {
    real: u8,
    jokers: u8,
    grouped: u8,
    /// 0 fecha as duas sequências, 1 segue a maior, 2 segue a menor, 3 segue as duas.
    mode: u8,
}
#[derive(Clone, Copy)]
struct Node {
    key: u32,
    score: i32,
    prev: u32,
    choice: Choice,
}

// Chave: 16 bits de sequências, 4 de pedras agrupadas, 1 de naipe repetido no grupo, 2 de curingas.
const GROUPED: u32 = 16;
const TWICE: u32 = 20;
const JOKERS: u32 = 21;

pub fn solve(table: &[Tile], hand: &[Tile], w: Weights) -> Option<Plan> {
    let mut must = [[0u8; 4]; 13];
    let mut may = [[0u8; 4]; 13];
    let mut ids: Vec<Vec<Tile>> = vec![vec![]; 52];
    let mut wild = vec![];
    let (mut wild_must, mut wild_all) = (0, 0);
    for (list, count, forced) in [(table, &mut must, 1), (hand, &mut may, 0)] {
        for &t in list {
            if joker(t) {
                wild_must += forced;
                wild_all += 1;
                wild.push(t);
            } else {
                count[number(t) - 1][suit(t)] += 1;
                ids[(number(t) - 1) * 4 + suit(t)].push(t);
            }
        }
    }

    let mut layers: Vec<Vec<Node>> = vec![vec![Node { key: 0, score: 0, prev: 0, choice: Choice::default() }]];
    let mut index: HashMap<u32, usize, BuildHasherDefault<Quick>> = HashMap::default();
    for step in 0..52 {
        let (n, s) = (step / 4, step % 4);
        let (lo, hi) = (must[n][s], must[n][s] + may[n][s]);
        let mut next: Vec<Node> = vec![];
        index.clear();
        for (from, node) in layers[step].iter().enumerate() {
            let runs = node.key >> (s * 4) & 15;
            let (a, b) = (runs >> 2, runs & 3);
            let spent = node.key >> JOKERS & 3;
            let (grouped, twice) = (node.key >> GROUPED & 15, node.key >> TWICE & 1);
            for real in lo..=hi {
                for jokers in 0..=(wild_all - spent as i32) as u8 {
                    let total = real + jokers;
                    for g in total.saturating_sub(2)..=total.min(2) {
                        let mut group = grouped + g as u32;
                        let mut double = twice | (g == 2) as u32;
                        if group > 8 {
                            continue;
                        }
                        if s == 3 {
                            let ok = group == 0 || (group == 3 || group == 4) && double == 0 || group >= 6;
                            if !ok {
                                continue;
                            }
                            (group, double) = (0, 0);
                        }
                        let mut push = |mode: u8, a: u32, b: u32| {
                            // Falta número para a sequência chegar a três.
                            let open = |x: u32| x == 0 || x + (12 - n as u32) >= 3;
                            if !open(a) || !open(b) {
                                return;
                            }
                            let key = node.key & 0xffff & !(15 << (s * 4))
                                | (a << 2 | b) << (s * 4)
                                | group << GROUPED
                                | double << TWICE
                                | (spent + jokers as u32) << JOKERS;
                            let score = node.score
                                + (real - lo) as i32 * (w.tile + w.per_number * (n as i32 + 1))
                                + jokers as i32 * w.joker_number * (n as i32 + 1);
                            let new = Node { key, score, prev: from as u32, choice: Choice { real, jokers, grouped: g, mode } };
                            match index.get(&key) {
                                Some(&i) if next[i].score >= score => {}
                                Some(&i) => next[i] = new,
                                None => {
                                    index.insert(key, next.len());
                                    next.push(new);
                                }
                            }
                        };
                        let done = |x: u32| x == 0 || x == 3;
                        let more = |x: u32| (x + 1).min(3);
                        match total - g {
                            0 if done(a) && done(b) => push(0, 0, 0),
                            1 => {
                                if done(b) {
                                    push(1, more(a), 0);
                                }
                                if done(a) && a != b {
                                    push(2, more(b), 0);
                                }
                            }
                            2 => push(3, more(a), more(b)),
                            _ => {}
                        }
                    }
                }
            }
        }
        layers.push(next);
    }

    let last = |node: &Node| {
        let used = (node.key >> JOKERS & 3) as i32;
        (used >= wild_must).then(|| node.score + (used - wild_must) * w.joker)
    };
    let (mut at, score) = layers[52].iter().enumerate().filter_map(|(i, n)| Some((i, last(n)?))).max_by_key(|x| x.1)?;
    let mut path = [Choice::default(); 52];
    for step in (0..52).rev() {
        let node = layers[step + 1][at];
        path[step] = node.choice;
        at = node.prev as usize;
    }

    // Refaz o caminho com as pedras de verdade; as da mesa entram antes das da mão.
    let mut sets: Vec<Set> = vec![];
    let mut wild = wild.into_iter();
    let mut runs: [[Set; 2]; 4] = Default::default();
    let mut groups: [Set; 2] = Default::default();
    for (step, c) in path.iter().enumerate() {
        let (n, s) = (step / 4, step % 4);
        let mut units: Set = ids[n * 4 + s][..c.real as usize].to_vec();
        units.extend(wild.by_ref().take(c.jokers as usize));
        let in_group = units.split_off(units.len() - c.grouped as usize);
        let [a, b] = &mut runs[s];
        let mut close = |r: &mut Set| {
            if !r.is_empty() {
                sets.push(std::mem::take(r));
            }
        };
        match c.mode {
            0 => {
                close(a);
                close(b);
            }
            1 => {
                close(b);
                a.push(units[0]);
            }
            2 => {
                close(a);
                b.push(units[0]);
                std::mem::swap(a, b);
            }
            _ => {
                a.push(units[0]);
                b.push(units[1]);
            }
        }
        if in_group.len() == 2 {
            groups[0].push(in_group[0]);
            groups[1].push(in_group[1]);
        } else {
            // Vai para a trinca mais vazia no fim, quando já se sabe quais naipes se repetem.
            groups[0].extend(in_group);
        }
        if s == 3 && !groups[0].is_empty() {
            let [mut one, mut two] = std::mem::take(&mut groups);
            if one.len() + two.len() >= 6 {
                deal(&mut one, &mut two, &path[n * 4..n * 4 + 4]);
                sets.push(two);
            }
            sets.push(one);
        }
    }
    sets.extend(runs.into_iter().flatten().filter(|r| !r.is_empty()));
    for s in &mut sets {
        // Nas trincas o curinga fica no fim; nas sequências a posição é que manda.
        if value(s).is_none() || s.iter().filter(|t| !joker(**t)).map(|&t| number(t)).collect::<Vec<_>>().windows(2).any(|w| w[0] == w[1]) {
            s.sort_by_key(|&t| if joker(t) { 9 } else { suit(t) });
        }
    }
    debug_assert!(sets.iter().all(|s| value(s).is_some()));
    Some(Plan { sets, score })
}

/// Passa para a segunda trinca as pedras de naipe único que faltam para ela.
fn deal(one: &mut Set, two: &mut Set, choices: &[Choice]) {
    let mut at = 0;
    let mut single = vec![];
    for c in choices {
        if c.grouped == 1 {
            single.push(at);
        }
        at += (c.grouped > 0) as usize;
    }
    while two.len() < 3 {
        two.push(one.remove(single.pop().unwrap()));
    }
}

/// Divide as pedras todas em conjuntos válidos, se der.
pub fn split(tiles: &[Tile]) -> Option<Vec<Set>> {
    solve(tiles, &[], MOST).map(|p| p.sets)
}

/// A melhor jogada mexendo o mínimo: a mesa que resulta, com os conjuntos intactos no mesmo lugar.
pub fn best(table: &[Set], hand: &[Tile], w: Weights) -> Option<Vec<Set>> {
    let mut loose = vec![true; table.len()];
    let gather = |loose: &[bool]| -> Set {
        table.iter().zip(loose).filter(|(_, l)| **l).flat_map(|(s, _)| s.iter().copied()).collect()
    };
    let mut plan = solve(&gather(&loose), hand, w)?;
    if plan.score <= 0 {
        return None;
    }
    for i in 0..table.len() {
        loose[i] = false;
        match solve(&gather(&loose), hand, w) {
            Some(p) if p.score == plan.score => plan = p,
            _ => loose[i] = true,
        }
    }
    // Cada conjunto desfeito dá o lugar ao novo que mais se parece com ele.
    let mut fresh = plan.sets;
    let mut out = vec![];
    for (set, loose) in table.iter().zip(loose) {
        if !loose {
            out.push(set.clone());
            continue;
        }
        let alike = |s: &Set| s.iter().filter(|t| set.contains(t)).count();
        if let Some((i, n)) = fresh.iter().map(alike).enumerate().max_by_key(|x| x.1) {
            if n > 0 {
                out.push(fresh.swap_remove(i));
            }
        }
    }
    out.extend(fresh);
    Some(out)
}
