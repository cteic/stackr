Feature: Agent payment activity
  @web
  Scenario: Inspect example payments without connecting a wallet
    Given the person opens agent payment activity
    When they load the example records
    Then they see spend separately from delivery outcomes
    When they clear the records
    Then the imported totals disappear

  @web
  Scenario: Reject an export containing a payment secret
    Given the person opens agent payment activity
    When they import an export containing a preimage
    Then the unsafe export is rejected without displaying its contents

  @web
  Scenario: Track newly recorded payments automatically
    Given the person opens agent payment activity
    When they connect local lnget
    Then the recorded payment appears
    Then a new payment appears without refreshing the page
    When they clear the records
    Then automatic tracking is disconnected

  @web
  Scenario: Show recorded agent and model spend alongside unknown payments
    Given recorded and unattributed payments
    When local tracking connects
    Then costs retain their recorded identities
