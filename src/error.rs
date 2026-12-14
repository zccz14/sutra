use std::fmt;

#[derive(Debug)]
pub enum SutraError {
    CheckFailed,
    Conflict(String),
    Invalid(String),
    Io(std::io::Error),
}

impl SutraError {
    pub fn exit_code(&self) -> i32 {
        match self {
            SutraError::CheckFailed => 1,
            SutraError::Conflict(_) | SutraError::Invalid(_) | SutraError::Io(_) => 2,
        }
    }
}

impl fmt::Display for SutraError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            SutraError::CheckFailed => write!(f, "sutra check failed"),
            SutraError::Conflict(msg) => write!(f, "conflict: {msg}"),
            SutraError::Invalid(msg) => write!(f, "error: {msg}"),
            SutraError::Io(err) => write!(f, "io error: {err}"),
        }
    }
}

impl std::error::Error for SutraError {}

impl From<std::io::Error> for SutraError {
    fn from(err: std::io::Error) -> Self {
        SutraError::Io(err)
    }
}

pub type Result<T> = std::result::Result<T, SutraError>;
