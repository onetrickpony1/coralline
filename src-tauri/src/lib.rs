pub mod data;
pub mod figures;
pub mod jasp;
mod paths;

#[cfg(feature = "app")]
mod app;
#[cfg(feature = "app")]
pub use app::{install_desktop_entry, run};
