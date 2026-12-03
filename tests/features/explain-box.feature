Feature: Explain an invoice or a transaction
  A person pastes a Lightning invoice or a raw Bitcoin transaction and reads
  what it is in one sentence. Decoding runs in the browser and never sends,
  signs or stores what was pasted. Web only: the decoder is WebAssembly.

  @web
  Scenario: The explain box says when the decoder is not deployed
    Given a fresh visitor
    And the explain decoder is not deployed
    When they open the explain box
    Then the explain box says the decoder is unavailable

  @web
  Scenario: A Lightning invoice reads as one sentence
    Given a fresh visitor
    And the explain decoder is built
    When they open the explain box
    And they explain the "1 cup coffee" example
    Then the explanation starts with "Pay 250,000 sats to 03e715...d9ad"

  @web
  Scenario: An output paying a watched wallet is marked as theirs
    Given a fresh visitor
    And the explain decoder is built
    And they watch the Bitcoin address "1Q5YjKVj5yQWHBBsyEBamkfph3cA6G9KK8" as "Cold storage"
    When they open the explain box
    And they explain the "Segwit with a height locktime" example
    Then an output is marked "Yours: Cold storage"
