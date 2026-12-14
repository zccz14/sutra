use std::process::ExitCode;

use clap::Parser;

use sutra::cli::{Cli, run};
use sutra::error::SutraError;

fn main() -> ExitCode {
    let cli = Cli::parse();
    match run(cli) {
        Ok(()) => ExitCode::SUCCESS,
        Err(SutraError::CheckFailed) => ExitCode::from(1),
        Err(err) => {
            eprintln!("{err}");
            ExitCode::from(err.exit_code() as u8)
        }
    }
}
