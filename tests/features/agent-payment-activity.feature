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
