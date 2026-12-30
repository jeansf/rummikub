//! A partida: distribuir, comprar, baixar e contar os pontos.

use crate::solver::{self, MOST, POINTS, THRIFTY};
use crate::tiles::*;
use serde::{Deserialize, Serialize};

#[derive(Clone, Copy, Serialize, Deserialize)]
pub struct Options {
    /// Pedras de cada um no começo.
    pub deal: usize,
    /// Pontos exigidos na primeira baixa.
    pub open: i32,
}

#[derive(Clone, Serialize, Deserialize)]
pub struct Player {
    pub hand: Vec<Tile>,
    pub opened: bool,
    pub score: i32,
}

#[derive(Clone, Serialize, Deserialize, PartialEq, Debug)]
#[serde(rename_all = "lowercase")]
pub enum Kind {
    Draw,
    Pass,
    Play,
}

#[derive(Clone, Serialize, Deserialize)]
pub struct Last {
    pub player: usize,
    pub kind: Kind,
    /// Pedras que saíram da mão para a mesa.
    pub tiles: Vec<Tile>,
}

#[derive(Clone, Serialize, Deserialize)]
pub struct Over {
    pub winner: usize,
    pub delta: Vec<i32>,
    /// Pontos que sobraram na mão de cada um.
    pub left: Vec<i32>,
    /// Acabou com o monte vazio, sem ninguém bater.
    pub blocked: bool,
}

#[derive(Clone, Serialize, Deserialize)]
pub struct Game {
    pub options: Options,
    pub players: Vec<Player>,
    pub table: Vec<Set>,
    pub pool: Vec<Tile>,
    pub turn: usize,
    pub starter: usize,
    pub round: u32,
    /// Sobe a cada jogada: identifica a vez a que uma mensagem se refere.
    pub serial: u32,
    pub passes: usize,
    pub last: Option<Last>,
    pub over: Option<Over>,
}

/// O que uma pessoa pode ver. As mãos dos outros não saem daqui antes do fim.
#[derive(Serialize)]
pub struct View<'a> {
    you: usize,
    hand: &'a [Tile],
    players: Vec<Seen>,
    table: &'a [Set],
    pool: usize,
    turn: usize,
    round: u32,
    serial: u32,
    options: Options,
    last: &'a Option<Last>,
    over: &'a Option<Over>,
    hands: Option<Vec<&'a [Tile]>>,
}
#[derive(Serialize)]
struct Seen {
    count: usize,
    opened: bool,
    score: i32,
}

type Done = Result<(), String>;
fn no<T>(why: &str) -> Result<T, String> {
    Err(why.into())
}

fn shuffled(mut seed: u64) -> Vec<Tile> {
    // SplitMix64, com sorteio sem viés.
    let mut next = || {
        seed = seed.wrapping_add(0x9E37_79B9_7F4A_7C15);
        let mut z = seed;
        z = (z ^ (z >> 30)).wrapping_mul(0xBF58_476D_1CE4_E5B9);
        z = (z ^ (z >> 27)).wrapping_mul(0x94D0_49BB_1331_11EB);
        z ^ (z >> 31)
    };
    let mut pool: Vec<Tile> = (0..TILES as u8).collect();
    for i in (1..pool.len()).rev() {
        let n = i as u64 + 1;
        let roll = loop {
            let r = next();
            if r < u64::MAX - u64::MAX % n {
                break r % n;
            }
        };
        pool.swap(i, roll as usize);
    }
    pool
}

impl Game {
    pub fn new(players: usize, options: Options, seed: u64) -> Result<Game, String> {
        if !(2..=4).contains(&players) || !(5..=20).contains(&options.deal) || !(0..=60).contains(&options.open) {
            return no("Configuração inválida.");
        }
        let mut g = Game {
            options,
            players: vec![Player { hand: vec![], opened: false, score: 0 }; players],
            table: vec![],
            pool: vec![],
            turn: 0,
            starter: (seed >> 7) as usize % players,
            round: 0,
            serial: 0,
            passes: 0,
            last: None,
            over: None,
        };
        g.deal(seed);
        Ok(g)
    }

    fn deal(&mut self, seed: u64) {
        self.pool = shuffled(seed);
        for p in &mut self.players {
            p.hand = self.pool.split_off(self.pool.len() - self.options.deal);
            p.opened = false;
        }
        self.table.clear();
        self.turn = self.starter;
        self.round += 1;
        self.serial += 1;
        self.passes = 0;
        self.last = None;
        self.over = None;
    }

    pub fn next_round(&mut self, seed: u64) -> Done {
        if self.over.is_none() {
            return no("A rodada ainda não acabou.");
        }
        self.starter = (self.starter + 1) % self.players.len();
        self.deal(seed);
        Ok(())
    }

    fn check_turn(&self, player: usize) -> Done {
        if self.over.is_some() {
            return no("A rodada acabou.");
        }
        if self.turn != player {
            return no("Não é a sua vez.");
        }
        Ok(())
    }

    /// Confere se a mesa proposta tem tudo o que estava na mesa e só pedras da mão a mais. Devolve estas.
    pub fn added(&self, player: usize, table: &[Set]) -> Result<Vec<Tile>, String> {
        let mut seen = [false; TILES];
        for &t in table.iter().flatten() {
            if t as usize >= TILES || std::mem::replace(&mut seen[t as usize], true) {
                return no("Pedra repetida ou inexistente.");
            }
        }
        for &t in self.table.iter().flatten() {
            if !std::mem::replace(&mut seen[t as usize], false) {
                return no("Pedra da mesa não pode sair dela.");
            }
        }
        let added: Vec<Tile> = (0..TILES as u8).filter(|&t| seen[t as usize]).collect();
        if added.iter().any(|t| !self.players[player].hand.contains(t)) {
            return no("Essa pedra não está na sua mão.");
        }
        Ok(added)
    }

    pub fn play(&mut self, player: usize, table: Vec<Set>) -> Done {
        self.check_turn(player)?;
        let table: Vec<Set> = table.into_iter().filter(|s| !s.is_empty()).collect();
        let added = self.added(player, &table)?;
        if added.is_empty() {
            return no("Baixe pelo menos uma pedra.");
        }
        if table.iter().any(|s| value(s).is_none()) {
            return no("Há conjunto incompleto na mesa.");
        }
        if !self.players[player].opened {
            if self.table.iter().any(|s| !table.contains(s)) {
                return no("Antes de abrir, não se mexe na mesa.");
            }
            let points: i32 = table.iter().filter(|s| added.contains(&s[0])).filter_map(|s| value(s)).sum();
            if points < self.options.open {
                return Err(format!("A abertura pede {} pontos.", self.options.open));
            }
            self.players[player].opened = true;
        }
        self.table = table;
        self.players[player].hand.retain(|t| !added.contains(t));
        self.passes = 0;
        let out = self.players[player].hand.is_empty();
        self.finish_turn(Last { player, kind: Kind::Play, tiles: added });
        if out {
            self.finish(player, false);
        }
        Ok(())
    }

    /// Compra uma pedra e passa a vez; com o monte vazio, só passa.
    pub fn draw(&mut self, player: usize) -> Done {
        self.check_turn(player)?;
        let kind = match self.pool.pop() {
            Some(t) => {
                self.players[player].hand.push(t);
                self.passes = 0;
                Kind::Draw
            }
            None => {
                self.passes += 1;
                Kind::Pass
            }
        };
        self.finish_turn(Last { player, kind, tiles: vec![] });
        if self.passes >= self.players.len() {
            let rank = |i: &usize| (cost(&self.players[*i].hand), self.players[*i].hand.len());
            let winner = (0..self.players.len()).min_by_key(rank).unwrap();
            self.finish(winner, true);
        }
        Ok(())
    }

    fn finish_turn(&mut self, last: Last) {
        self.turn = (self.turn + 1) % self.players.len();
        self.serial += 1;
        self.last = Some(last);
    }

    fn finish(&mut self, winner: usize, blocked: bool) {
        let left: Vec<i32> = self.players.iter().map(|p| cost(&p.hand)).collect();
        let mut delta: Vec<i32> = left.iter().map(|l| left[winner] - l).collect();
        delta[winner] = -delta.iter().sum::<i32>();
        for (p, d) in self.players.iter_mut().zip(&delta) {
            p.score += d;
        }
        self.over = Some(Over { winner, delta, left, blocked });
    }

    pub fn view(&self, you: usize) -> View<'_> {
        View {
            you,
            hand: &self.players[you].hand,
            players: self.players.iter().map(|p| Seen { count: p.hand.len(), opened: p.opened, score: p.score }).collect(),
            table: &self.table,
            pool: self.pool.len(),
            turn: self.turn,
            round: self.round,
            serial: self.serial,
            options: self.options,
            last: &self.last,
            over: &self.over,
            hands: self.over.is_some().then(|| self.players.iter().map(|p| p.hand.as_slice()).collect()),
        }
    }

    /// A jogada do computador; `None` é comprar. No nível 0 ele só usa a própria mão e as pontas da mesa;
    /// no 1 reorganiza a mesa, mas a cada vez só repara em metade dela; no 2 enxerga tudo.
    pub fn bot(&self, player: usize, level: u8) -> Option<Vec<Set>> {
        let p = &self.players[player];
        let danger = self.players.iter().enumerate().any(|(i, o)| i != player && o.hand.len() <= 3);
        if !p.opened || level >= 2 {
            return suggest(&self.table, &p.hand, p.opened, self.options.open, danger || level < 2);
        }
        if level == 0 {
            return simple(&self.table, &p.hand);
        }
        let noticed = |s: &Set| (s[0] as u32 * 31 + self.serial * 17) / 8 % 2 == 0;
        let (seen, rest): (Vec<Set>, Vec<Set>) = self.table.iter().cloned().partition(noticed);
        let play = suggest(&seen, &p.hand, true, 0, true)?;
        Some([rest, play].concat())
    }
}

/// A melhor jogada para esta mão, ou `None` se não houver.
pub fn suggest(table: &[Set], hand: &[Tile], opened: bool, open: i32, spend: bool) -> Option<Vec<Set>> {
    if !opened {
        let plan = solver::solve(&[], hand, POINTS)?;
        let points: i32 = plan.sets.iter().filter_map(|s| value(s)).sum();
        if plan.sets.is_empty() || points < open {
            return None;
        }
        return Some([table.to_vec(), plan.sets].concat());
    }
    let all = solver::best(table, hand, MOST)?;
    let count = |sets: &[Set]| sets.iter().map(Vec::len).sum::<usize>();
    if spend || count(&all) - count(table) == hand.len() || !hand.iter().any(|&t| joker(t)) {
        return Some(all);
    }
    solver::best(table, hand, THRIFTY)
}

/// Sem reorganizar nada: conjuntos da mão e pedras nas pontas do que já está na mesa.
fn simple(table: &[Set], hand: &[Tile]) -> Option<Vec<Set>> {
    let plan = solver::solve(&[], hand, MOST)?;
    let mut left: Vec<Tile> = hand.iter().copied().filter(|t| !plan.sets.iter().flatten().any(|u| u == t)).collect();
    let mut out = [table.to_vec(), plan.sets].concat();
    let mut again = true;
    while std::mem::take(&mut again) {
        for set in &mut out {
            left.retain(|&t| {
                let new = arrange(&[set.as_slice(), &[t]].concat());
                let fits = !joker(t) && new.len() == 1 && value(&new[0]).is_some();
                if fits {
                    *set = new.into_iter().next().unwrap();
                    again = true;
                }
                !fits
            });
        }
    }
    (out.iter().map(Vec::len).sum::<usize>() > table.iter().map(Vec::len).sum()).then_some(out)
}

#[cfg(test)]
mod tests {
    use super::*;
    const RULES: Options = Options { deal: 14, open: 30 };

    fn t(s: usize, n: usize) -> Tile {
        (s * 13 + n - 1) as Tile
    }

    fn whole(g: &Game) {
        let mut all: Vec<Tile> = g.pool.iter().chain(g.table.iter().flatten()).chain(g.players.iter().flat_map(|p| &p.hand)).copied().collect();
        all.sort();
        assert_eq!(all, (0..106).collect::<Vec<_>>());
        assert_eq!(g.players.iter().map(|p| p.score).sum::<i32>(), 0);
    }

    /// Partidas inteiras entre computadores: toda jogada sugerida tem de ser aceita e nenhuma pedra some.
    #[test]
    fn bots_finish() {
        let (mut turns, mut slowest) = (0, 0.0f64);
        for (strong, weak) in [(1, 0), (2, 1), (2, 0)] {
            let (mut wins, mut blocked) = ([0; 2], 0);
            for seed in 0..100u64 {
                let n = [2, 4, 3][seed as usize % 3];
                let mut g = Game::new(n, RULES, seed * 7919).unwrap();
                for turn in 0.. {
                    assert!(turn < 600, "partida sem fim");
                    let clock = std::time::Instant::now();
                    let play = g.bot(g.turn, if g.turn % 2 == 0 { strong } else { weak });
                    slowest = slowest.max(clock.elapsed().as_secs_f64());
                    match play {
                        Some(t) => g.play(g.turn, t).unwrap(),
                        None => g.draw(g.turn).unwrap(),
                    }
                    whole(&g);
                    turns += 1;
                    if let Some(o) = &g.over {
                        blocked += o.blocked as i32;
                        wins[o.winner % 2] += (n % 2 == 0) as i32;
                        break;
                    }
                }
            }
            println!("nível {strong} x {weak}: {wins:?}, {blocked} travadas");
            assert!(wins[0] > wins[1]);
        }
        println!("{turns} jogadas, a mais demorada {:.1} ms", slowest * 1000.0);
    }

    /// O solucionador contra a busca exaustiva, em mãos pequenas.
    #[test]
    fn solver_is_optimal() {
        fn brute(left: &[Tile]) -> usize {
            // O máximo de pedras em conjuntos disjuntos: a primeira fica de fora ou entra em algum.
            let Some((&first, rest)) = left.split_first() else { return 0 };
            let mut top = brute(rest);
            for mask in 0u32..1 << rest.len() {
                let size = mask.count_ones();
                if !(2..=4).contains(&size) {
                    continue;
                }
                let pick: Vec<Tile> = std::iter::once(first).chain((0..rest.len()).filter(|i| mask >> i & 1 == 1).map(|i| rest[i])).collect();
                let sets = arrange(&pick);
                if sets.len() == 1 && value(&sets[0]).is_some() {
                    let others: Vec<Tile> = (0..rest.len()).filter(|i| mask >> i & 1 == 0).map(|i| rest[i]).collect();
                    top = top.max(pick.len() + brute(&others));
                }
            }
            top
        }
        for seed in 0..400 {
            // Baralho curto, para haver jogo.
            let hand: Vec<Tile> = shuffled(seed).into_iter().filter(|&t| joker(t) || number(t) <= 5).take(10).collect();
            let plan = solver::solve(&[], &hand, MOST).unwrap();
            assert!(plan.sets.iter().all(|s| value(s).is_some()), "{:?}", plan.sets);
            assert_eq!(plan.sets.iter().map(Vec::len).sum::<usize>(), brute(&hand), "{hand:?}");
        }
    }

    #[test]
    fn opening_and_theft() {
        let mut g = Game::new(2, RULES, 1).unwrap();
        g.turn = 0;
        g.table = vec![vec![t(0, 1), t(0, 2), t(0, 3)]];
        g.players[0].hand = vec![t(0, 4), t(1, 10), t(2, 10), t(3, 10), t(1, 5), t(2, 5), t(3, 5)];
        let old = g.table[0].clone();
        let low = vec![t(1, 5), t(2, 5), t(3, 5)];
        let high = vec![t(1, 10), t(2, 10), t(3, 10)];
        assert!(g.clone().play(1, vec![old.clone(), high.clone()]).is_err(), "fora da vez");
        assert!(g.clone().play(0, vec![old.clone(), low]).is_err(), "poucos pontos");
        assert!(g.clone().play(0, vec![high.clone()]).is_err(), "sumiu com a mesa");
        assert!(g.clone().play(0, vec![[old.clone(), vec![t(0, 4)]].concat(), high.clone()]).is_err(), "mexeu antes de abrir");
        assert!(g.clone().play(0, vec![old.clone(), vec![t(1, 11), t(1, 12), t(1, 13)]]).is_err(), "pedra que não tem");
        assert!(g.clone().play(0, vec![old.clone()]).is_err(), "nada baixado");
        g.play(0, vec![old.clone(), high.clone()]).unwrap();
        g.turn = 0;
        g.play(0, vec![[old, vec![t(0, 4)]].concat(), high]).unwrap();
        assert_eq!(g.players[0].hand.len(), 3);
    }

    #[test]
    fn blocked_round() {
        let mut g = Game::new(3, RULES, 5).unwrap();
        g.pool.clear();
        g.players[0].hand = vec![t(0, 9)];
        g.players[1].hand = vec![t(0, 2)];
        g.players[2].hand = vec![JOKER];
        for _ in 0..3 {
            g.draw(g.turn).unwrap();
        }
        let o = g.over.clone().unwrap();
        assert_eq!((o.winner, o.delta, o.blocked), (1, vec![-7, 35, -28], true));
        assert!(g.draw(g.turn).is_err());
        g.next_round(9).unwrap();
        assert_eq!(g.round, 2);
    }
}
