use yaml_rust2::YamlLoader;

#[test]
fn action_metadata_is_valid_for_marketplace() {
    let text = include_str!("../action.yml");
    let docs = YamlLoader::load_from_str(text).expect("action.yml must be valid YAML");
    let action = &docs[0];
    let description = action["description"]
        .as_str()
        .expect("action.yml description must be a string");
    assert!(
        description.chars().count() < 125,
        "Marketplace description must be under 125 characters, got {}",
        description.chars().count()
    );
    assert_eq!(action["name"].as_str(), Some("deps-watch"));
    assert!(action["runs"].as_hash().is_some(), "action.yml needs runs");
    assert!(
        action["branding"].as_hash().is_some(),
        "action.yml needs branding"
    );
}
