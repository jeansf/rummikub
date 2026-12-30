//! Pedras e conjuntos.
//!
//! São 106 pedras: os números de 1 a 13 em quatro naipes, cada uma repetida duas vezes, e dois curingas.
//! O código da pedra é `cópia * 52 + naipe * 13 + (número - 1)`; os curingas são 104 e 105.

pub type Tile = u8;
pub type Set = Vec<Tile>;

pub const TILES: usize = 106;
pub const JOKER: Tile = 104;
/// Quanto pesa um curinga que sobra na mão.
pub const JOKER_COST: i32 = 30;

pub fn joker(t: Tile) -> bool {
    t >= JOKER
}
pub fn number(t: Tile) -> usize {
    t as usize % 52 % 13 + 1
}
pub fn suit(t: Tile) -> usize {
    t as usize % 52 / 13
}
pub fn cost(hand: &[Tile]) -> i32 {
    hand.iter().map(|&t| if joker(t) { JOKER_COST } else { number(t) as i32 }).sum()
}

/// Pontos do conjunto, com o curinga valendo a pedra que substitui; `None` se não for válido.
/// Numa sequência a ordem conta: é a posição que diz o que o curinga representa.
pub fn value(set: &[Tile]) -> Option<i32> {
    run(set).max(group(set))
}

fn group(set: &[Tile]) -> Option<i32> {
    if !(3..=4).contains(&set.len()) {
        return None;
    }
    let mut seen = [false; 4];
    let mut n = None;
    for &t in set.iter().filter(|&&t| !joker(t)) {
        if *n.get_or_insert(number(t)) != number(t) || std::mem::replace(&mut seen[suit(t)], true) {
            return None;
        }
    }
    Some((n? * set.len()) as i32)
}

fn run(set: &[Tile]) -> Option<i32> {
    if !(3..=13).contains(&set.len()) {
        return None;
    }
    let (at, &first) = set.iter().enumerate().find(|(_, &t)| !joker(t))?;
    let start = number(first).checked_sub(at).filter(|&s| s >= 1)?;
    if start + set.len() - 1 > 13 {
        return None;
    }
    let fits = |(i, &t): (usize, &Tile)| joker(t) || (suit(t) == suit(first) && number(t) == start + i);
    set.iter().enumerate().all(fits).then(|| (0..set.len()).map(|i| (start + i) as i32).sum())
}

/// As pedras como um conjunto só, já em ordem, mesmo que ainda falte alguma para ele valer.
/// `None` se elas não tiverem como ficar juntas.
fn together(tiles: &[Tile]) -> Option<Set> {
    let (jokers, mut real): (Set, Set) = tiles.iter().partition(|&&t| joker(t));
    if real.is_empty() {
        return Some(jokers);
    }
    if real.len() == 1 && (jokers.is_empty() || value(tiles).is_some()) {
        return Some(tiles.to_vec());
    }
    if real.len() > 1 && real.iter().all(|&t| number(t) == number(real[0])) {
        real.sort_by_key(|&t| suit(t));
        let apart = real.windows(2).all(|w| suit(w[0]) != suit(w[1]));
        return (apart && tiles.len() <= 4).then(|| [real, jokers].concat());
    }
    if value(tiles).is_some() {
        return Some(tiles.to_vec());
    }
    if real.iter().any(|&t| suit(t) != suit(real[0])) {
        return None;
    }
    real.sort_by_key(|&t| number(t));
    line_up(tiles, &real, &jokers)
}

/// Arruma as pedras que alguém juntou: ordena, encaixa os curingas e divide no que for preciso.
/// Todo conjunto devolvido faz sentido: ou vale, ou é o começo de um que pode valer.
pub fn arrange(tiles: &[Tile]) -> Vec<Set> {
    if tiles.is_empty() {
        return vec![];
    }
    if let Some(set) = together(tiles) {
        return vec![set];
    }
    if tiles.len() >= 6 {
        if let Some(sets) = crate::solver::split(tiles) {
            return sets;
        }
    }
    let (mut jokers, mut real): (Set, Set) = tiles.iter().partition(|&&t| joker(t));
    let mut out: Vec<Set> = vec![];
    if real.iter().all(|&t| suit(t) == suit(real[0])) {
        // Corta nas repetidas e nos buracos que os curingas não tapam.
        real.sort_by_key(|&t| number(t));
        for t in real {
            match out.last_mut() {
                Some(set) if number(t) > number(*set.last().unwrap()) && number(t) - number(*set.last().unwrap()) - 1 <= jokers.len() => {
                    let holes = number(t) - number(*set.last().unwrap()) - 1;
                    set.extend(jokers.drain(..holes));
                    set.push(t);
                }
                _ => out.push(vec![t]),
            }
        }
    } else if real.iter().all(|&t| number(t) == number(real[0])) {
        // Repetidas vão para um segundo conjunto; o curinga que sobrou da quadra fica livre.
        let (mut one, mut two): (Set, Set) = (vec![], vec![]);
        for t in real {
            if one.iter().any(|&o| suit(o) == suit(t)) { &mut two } else { &mut one }.push(t);
        }
        out.extend([one, two].into_iter().filter(|s| !s.is_empty()));
    } else {
        return sort_out(tiles, false);
    }
    // Curinga que sobrou completa um conjunto, se houver algum que ele complete.
    for j in jokers {
        let fit = out.iter_mut().find_map(|set| {
            let new = together(&[set.as_slice(), &[j]].concat()).filter(|n| value(set).is_none() && value(n).is_some())?;
            Some(*set = new)
        });
        if fit.is_none() {
            out.push(vec![j]);
        }
    }
    out
}

/// Separa pedras quaisquer: primeiro os conjuntos prontos, depois os começos de conjunto, da mais
/// comprida para a mais curta, e no fim as avulsas. `near` aceita que falte uma no meio, como 4 e 6.
pub fn sort_out(tiles: &[Tile], near: bool) -> Vec<Set> {
    // Na mão, o curinga só entra onde faz falta: não se gasta num conjunto que já vale sem ele.
    let weights = if near { crate::solver::THRIFTY } else { crate::solver::MOST };
    let mut out = crate::solver::solve(&[], tiles, weights).map_or(vec![], |p| p.sets);
    out.sort_by_key(|s| s.iter().find(|t| !joker(**t)).map(|&t| (suit(t), number(t))));
    let mut left: Set = tiles.iter().copied().filter(|t| !out.iter().flatten().any(|o| o == t)).collect();
    left.sort_by_key(|&t| if joker(t) { (9, 0) } else { (suit(t), number(t)) });
    loop {
        let mut top: Set = vec![];
        for reach in 1..=1 + near as usize {
            for &t in left.iter().filter(|&&t| !joker(t)) {
                let mut row = vec![t];
                let mut same = vec![t];
                for &u in left.iter().filter(|&&u| !joker(u)) {
                    let last = *row.last().unwrap();
                    if suit(u) == suit(last) && number(u) > number(last) && number(u) - number(last) <= reach {
                        row.push(u);
                    }
                    if number(u) == number(t) && same.iter().all(|&o| suit(o) != suit(u)) {
                        same.push(u);
                    }
                }
                for set in [row, same] {
                    if set.len() > top.len().max(1) {
                        top = set;
                    }
                }
            }
        }
        if top.is_empty() {
            break;
        }
        left.retain(|t| !top.contains(t));
        out.push(top);
    }
    out.extend(left.into_iter().map(|t| vec![t]));
    out
}

/// Onde as pedras caem: num conjunto, na ponta mais próxima, ou num espaço vazio antes do conjunto `at`.
#[derive(Clone, Copy, serde::Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Spot {
    Set { at: usize, front: bool },
    New { at: usize },
}

/// Leva `ids`, da mão ou da mesa, para `spot`, e arruma tudo o que foi mexido. O que não combina com
/// o conjunto de destino fica ao lado dele, sem desmanchá-lo.
pub fn place(table: &[Set], ids: &[Tile], spot: Spot) -> Vec<Set> {
    let mut out: Vec<Set> = vec![];
    let mut new = arrange(ids);
    for (i, set) in table.iter().enumerate() {
        if matches!(spot, Spot::New { at } if at == i) {
            out.append(&mut new);
        }
        let rest: Set = set.iter().copied().filter(|t| !ids.contains(t)).collect();
        match spot {
            Spot::Set { at, front } if at == i => out.extend(join(&rest, ids, front)),
            _ if rest.len() == set.len() => out.push(rest),
            _ => out.extend(arrange(&rest)),
        }
    }
    if matches!(spot, Spot::New { .. }) {
        out.append(&mut new);
        return out;
    }
    // Devolver a pedra que faltava religa os pedaços da sequência que ela dividia.
    while let Some(k) = out.iter().position(|s| s.contains(&ids[0])) {
        let mend = [k.wrapping_sub(1), k + 1].into_iter().find_map(|j| {
            let piece = out.get(j).filter(|s| value(s).is_none())?;
            let whole = together(&[out[k].as_slice(), piece].concat())?;
            run(&whole).map(|_| (j, whole))
        });
        let Some((j, whole)) = mend else { break };
        out[k] = whole;
        out.remove(j);
    }
    out
}

fn join(rest: &[Tile], ids: &[Tile], front: bool) -> Vec<Set> {
    let all = if front { [ids, rest].concat() } else { [rest, ids].concat() };
    let sets = arrange(&all);
    let valid = sets.iter().filter(|s| value(s).is_some()).count();
    let real: Set = all.iter().copied().filter(|&t| !joker(t)).collect();
    let kin = real.iter().all(|&t| suit(t) == suit(real[0])) || real.iter().all(|&t| number(t) == number(real[0]));
    if sets.len() == 1 || valid == sets.len() || kin && valid > 0 && sets.len() == 2 {
        return sets;
    }
    [arrange(rest), arrange(ids)].concat()
}

/// Sequência com os curingas tapando os buracos e o resto nas pontas, começando pelo lado em que estavam.
fn line_up(tiles: &[Tile], real: &[Tile], jokers: &[Tile]) -> Option<Set> {
    if real.windows(2).any(|w| number(w[0]) == number(w[1])) {
        return None;
    }
    let (low, high) = (number(real[0]), number(*real.last()?));
    let holes = high - low + 1 - real.len();
    let spare = jokers.len().checked_sub(holes)?;
    let lead = tiles.iter().take_while(|&&t| joker(t)).count();
    let mut front = spare.min(lead).min(low - 1);
    let back = (spare - front).min(13 - high);
    front = spare - back;
    if front > low - 1 {
        return None;
    }
    let mut left = jokers.iter().copied();
    let mut set: Set = left.by_ref().take(front).collect();
    set.push(real[0]);
    for w in real.windows(2) {
        set.extend(left.by_ref().take(number(w[1]) - number(w[0]) - 1));
        set.push(w[1]);
    }
    set.extend(left);
    Some(set)
}

#[cfg(test)]
mod tests {
    use super::*;
    const J: Tile = 104;
    const K: Tile = 105;
    fn t(s: usize, n: usize) -> Tile {
        (s * 13 + n - 1) as Tile
    }

    #[test]
    fn values() {
        assert_eq!(value(&[t(0, 4), t(0, 5), t(0, 6)]), Some(15));
        assert_eq!(value(&[t(0, 4), t(1, 5), t(0, 6)]), None);
        assert_eq!(value(&[t(0, 12), t(0, 13), t(0, 1)]), None);
        assert_eq!(value(&[t(0, 9), t(1, 9), t(2, 9), t(3, 9)]), Some(36));
        assert_eq!(value(&[t(0, 9), t(1, 9), t(1, 9) + 52]), None);
        assert_eq!(value(&[J, t(0, 5), t(0, 6)]), Some(15));
        assert_eq!(value(&[J, t(0, 1), t(0, 2)]), None);
        assert_eq!(value(&[t(0, 12), t(0, 13), J]), None);
        assert_eq!(value(&[t(0, 5), J, K]), Some(18));
        assert_eq!(value(&[t(0, 9), t(1, 9)]), None);
    }

    #[test]
    fn arranges() {
        assert_eq!(arrange(&[t(0, 6), t(0, 4), t(0, 5)]), [[t(0, 4), t(0, 5), t(0, 6)]]);
        // O 5 tomou o lugar do curinga, que vai para a ponta.
        assert_eq!(arrange(&[t(0, 4), J, t(0, 6), t(0, 5)]), [[t(0, 4), t(0, 5), t(0, 6), J]]);
        assert_eq!(arrange(&[J, t(0, 12), t(0, 13)]), [[J, t(0, 12), t(0, 13)]]);
        assert_eq!(arrange(&[t(0, 12), t(0, 13), J]), [[J, t(0, 12), t(0, 13)]]);
        // Repetida no meio da sequência: divide em duas.
        let mut long: Set = (4..=9).map(|n| t(0, n)).collect();
        long.push(t(0, 6) + 52);
        let two = arrange(&long);
        assert_eq!(two.len(), 2);
        assert!(two.iter().all(|s| value(s).is_some()));
        // Tirar a do meio deixa os dois pedaços, prontos ou não.
        assert_eq!(arrange(&[t(0, 4), t(0, 5), t(0, 7), t(0, 8), t(0, 9)]), [vec![t(0, 4), t(0, 5)], vec![t(0, 7), t(0, 8), t(0, 9)]]);
        // A quarta pedra solta o curinga da quadra.
        assert_eq!(arrange(&[t(0, 5), t(1, 5), t(2, 5), J, t(3, 5)]), [vec![t(0, 5), t(1, 5), t(2, 5), t(3, 5)], vec![J]]);
        // Pedras sem relação: cada combinação no seu conjunto.
        assert_eq!(arrange(&[t(0, 1), t(1, 7), t(0, 2), t(0, 3)]), [vec![t(0, 1), t(0, 2), t(0, 3)], vec![t(1, 7)]]);
    }

    #[test]
    fn hand_keeps_the_joker() {
        assert_eq!(sort_out(&[t(0, 1), J, t(0, 3), t(0, 2)], true), [vec![t(0, 1), t(0, 2), t(0, 3)], vec![J]]);
        assert_eq!(sort_out(&[t(0, 1), J, t(0, 3)], true), [[t(0, 1), J, t(0, 3)]]);
        assert_eq!(sort_out(&[t(0, 4), t(1, 9), t(0, 6)], true), [vec![t(0, 4), t(0, 6)], vec![t(1, 9)]]);
    }

    #[test]
    fn places() {
        let on = |at| Spot::Set { at, front: false };
        let row = |a: usize, b: usize| -> Set { (a..=b).map(|n| t(0, n)).collect() };
        let trio = vec![t(0, 9), t(1, 9), t(2, 9)];
        // Encaixa na ponta e completa a quadra.
        assert_eq!(place(&[row(4, 6)], &[t(0, 7)], on(0)), [row(4, 7)]);
        assert_eq!(place(&[trio.clone()], &[t(3, 9)], on(0))[0].len(), 4);
        // O que não combina fica ao lado e o conjunto continua inteiro.
        for stray in [t(1, 3), t(0, 11), t(0, 5) + 52] {
            assert_eq!(place(&[row(4, 6), trio.clone()], &[stray], on(0)), [row(4, 6), vec![stray], trio.clone()]);
        }
        // Repetida divide a sequência onde dá.
        assert_eq!(place(&[row(3, 6)], &[t(0, 5) + 52], on(0)).len(), 2);
        // Tirar do meio separa; devolver religa.
        let cut = place(&[row(4, 8)], &[t(0, 6)], Spot::New { at: 1 });
        assert_eq!(cut, [row(4, 5), row(7, 8), row(6, 6)]);
        assert_eq!(place(&cut, &[t(0, 6)], on(0)), [row(4, 8)]);
        // Conjunto novo cai onde foi solto.
        assert_eq!(place(&[row(1, 3), row(4, 6)], &trio, Spot::New { at: 1 })[1], trio);
        // Um conjunto inteiro sobre outro.
        assert_eq!(place(&[row(1, 3), trio.clone(), row(4, 6)], &row(4, 6), on(0)), [row(1, 6), trio]);
    }

    /// Movimentos ao acaso, um atrás do outro: nenhuma pedra some nem se repete.
    #[test]
    fn places_keep_every_tile() {
        let mut seed = 7usize;
        let mut roll = |n: usize| {
            seed = seed.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
            (seed >> 33) % n
        };
        let mut table: Vec<Set> = vec![];
        let mut hand: Set = (0..106).filter(|n| n % 3 != 1 || *n > 100).collect();
        let all = hand.len();
        for _ in 0..3000 {
            let ids: Set = if !hand.is_empty() && roll(3) > 0 {
                vec![hand.swap_remove(roll(hand.len()))]
            } else if table.is_empty() {
                continue;
            } else {
                let set = &table[roll(table.len())];
                if roll(4) == 0 { set.clone() } else { vec![set[roll(set.len())]] }
            };
            let at = roll(table.len() + 1);
            let spot = if at < table.len() && roll(4) > 0 { Spot::Set { at, front: roll(2) == 0 } } else { Spot::New { at } };
            table = place(&table, &ids, spot);
            let mut seen: Set = table.iter().flatten().chain(&hand).copied().collect();
            seen.sort();
            seen.dedup();
            assert_eq!(seen.len(), all);
            assert_eq!(table.iter().map(Vec::len).sum::<usize>() + hand.len(), all);
            assert!(table.iter().all(|s| !s.is_empty()));
        }
    }
}
