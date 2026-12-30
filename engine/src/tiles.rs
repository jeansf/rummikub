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

/// Arruma as pedras que alguém juntou: ordena o conjunto, encaixa os curingas e, se ele só valer
/// dividido, divide. O que não tem jeito volta como um conjunto só, para a pessoa terminar.
pub fn arrange(tiles: &[Tile]) -> Vec<Set> {
    if tiles.is_empty() {
        return vec![];
    }
    let mut real: Set = tiles.iter().copied().filter(|&t| !joker(t)).collect();
    let jokers: Set = tiles.iter().copied().filter(|&t| joker(t)).collect();
    if real.is_empty() {
        return vec![jokers];
    }
    if real.iter().all(|&t| number(t) == number(real[0])) && (real.len() > 1 || value(tiles).is_none()) {
        real.sort_by_key(|&t| suit(t));
        let set = [real.clone(), jokers.clone()].concat();
        // Uma pedra só com um curinga ao lado também pode virar sequência: fica como a pessoa pôs.
        if real.len() > 1 && (value(&set).is_some() || set.len() < 6) {
            return vec![set];
        }
        if real.len() == 1 {
            return vec![tiles.to_vec()];
        }
    }
    if value(tiles).is_some() {
        return vec![tiles.to_vec()];
    }
    let same = real.iter().all(|&t| suit(t) == suit(real[0]));
    if same {
        real.sort_by_key(|&t| number(t));
        if let Some(set) = line_up(tiles, &real, &jokers) {
            return vec![set];
        }
    }
    if tiles.len() >= 6 {
        if let Some(sets) = crate::solver::split(tiles) {
            return sets;
        }
    }
    if same {
        // Mostra os curingas nos primeiros buracos.
        let mut left = jokers.into_iter();
        let mut set = vec![real[0]];
        for w in real.windows(2) {
            for _ in number(w[0]) + 1..number(w[1]) {
                set.extend(left.next());
            }
            set.push(w[1]);
        }
        set.extend(left);
        return vec![set];
    }
    vec![tiles.to_vec()]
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
        // Tirar a do meio de sete deixa duas sequências; de cinco, um conjunto por terminar.
        assert_eq!(arrange(&[t(0, 1), t(0, 2), t(0, 3), t(0, 5), t(0, 6), t(0, 7)]).len(), 2);
        assert_eq!(arrange(&[t(0, 1), t(0, 2), t(0, 4), t(0, 5)]).len(), 1);
        assert_eq!(arrange(&[t(0, 1), t(1, 7)]).len(), 1);
    }
}
