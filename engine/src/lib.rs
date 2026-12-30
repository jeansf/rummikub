//! Ponte com o JavaScript: um pedido em JSON entra, uma resposta em JSON sai. O motor não guarda nada;
//! a partida vai e volta inteira, e por isso salvar e retomar é só guardar o JSON.

pub mod game;
pub mod solver;
pub mod tiles;

use game::{Game, Options};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::cell::RefCell;
use tiles::{Set, Spot, Tile, TILES};

#[derive(Deserialize)]
#[serde(tag = "op", rename_all = "lowercase")]
enum Ask {
    New { players: usize, options: Options, seed: [u32; 2] },
    Next { game: Game, seed: [u32; 2] },
    Play { game: Game, player: usize, table: Vec<Set> },
    Draw { game: Game, player: usize },
    Bot { game: Game, player: usize, level: u8 },
    /// Confere uma mesa ainda em montagem.
    Draft { game: Game, player: usize, table: Vec<Set> },
    View { game: Game, player: usize },
    Values { table: Vec<Set> },
    /// Leva pedras para um lugar da mesa.
    Place { table: Vec<Set>, ids: Vec<Tile>, spot: Spot },
    /// Separa a mão em combinações prontas, começos e avulsas.
    Sort { hand: Vec<Tile> },
    Hint { table: Vec<Set>, hand: Vec<Tile>, opened: bool, open: i32 },
}

fn seed(s: [u32; 2]) -> u64 {
    (s[0] as u64) << 32 | s[1] as u64
}

fn known<'a>(mut tiles: impl Iterator<Item = &'a Tile>) -> Result<(), String> {
    let mut seen = [false; TILES];
    if tiles.any(|&t| t as usize >= TILES || std::mem::replace(&mut seen[t as usize], true)) {
        return Err("Pedra inválida.".into());
    }
    Ok(())
}

fn out<T: Serialize>(v: &T) -> Value {
    serde_json::to_value(v).unwrap()
}

fn answer(input: &[u8]) -> Result<Value, String> {
    let ask = serde_json::from_slice::<Ask>(input).map_err(|e| e.to_string())?;
    let seat = |g: &Game, p: usize| if p < g.players.len() { Ok(()) } else { Err("Lugar inválido.".to_string()) };
    Ok(match ask {
        Ask::New { players, options, seed: s } => out(&Game::new(players, options, seed(s))?),
        Ask::Next { mut game, seed: s } => {
            game.next_round(seed(s))?;
            out(&game)
        }
        Ask::Play { mut game, player, table } => {
            seat(&game, player)?;
            game.play(player, table)?;
            out(&game)
        }
        Ask::Draw { mut game, player } => {
            seat(&game, player)?;
            game.draw(player)?;
            out(&game)
        }
        Ask::Bot { game, player, level } => {
            seat(&game, player)?;
            out(&game.bot(player, level))
        }
        Ask::Draft { game, player, table } => {
            seat(&game, player)?;
            out(&game.added(player, &table)?)
        }
        Ask::View { game, player } => {
            seat(&game, player)?;
            out(&game.view(player))
        }
        Ask::Values { table } => out(&table.iter().map(|s| tiles::value(s)).collect::<Vec<_>>()),
        Ask::Place { table, ids, spot } => {
            known(table.iter().flatten())?;
            known(ids.iter())?;
            if ids.is_empty() {
                return Err("Nenhuma pedra para mover.".into());
            }
            out(&tiles::place(&table, &ids, spot))
        }
        Ask::Sort { hand } => {
            known(hand.iter())?;
            out(&tiles::sort_out(&hand, true))
        }
        Ask::Hint { table, hand, opened, open } => {
            known(table.iter().flatten().chain(&hand))?;
            out(&game::suggest(&table, &hand, opened, open, false))
        }
    })
}

thread_local! {
    static BUFFER: RefCell<Vec<u8>> = const { RefCell::new(Vec::new()) };
}

/// Reserva espaço para o pedido e diz onde escrevê-lo.
#[no_mangle]
pub extern "C" fn reserve(len: usize) -> *mut u8 {
    BUFFER.with(|b| {
        let mut b = b.borrow_mut();
        *b = vec![0; len];
        b.as_mut_ptr()
    })
}

/// Atende o pedido. A resposta, `{"ok": …}` ou `{"err": "…"}`, fica em `reply`.
#[no_mangle]
pub extern "C" fn call() -> usize {
    BUFFER.with(|b| {
        let mut b = b.borrow_mut();
        let out = match answer(&b) {
            Ok(v) => json!({ "ok": v }),
            Err(e) => json!({ "err": e }),
        };
        *b = out.to_string().into_bytes();
        b.len()
    })
}

#[no_mangle]
pub extern "C" fn reply() -> *const u8 {
    BUFFER.with(|b| b.borrow().as_ptr())
}
