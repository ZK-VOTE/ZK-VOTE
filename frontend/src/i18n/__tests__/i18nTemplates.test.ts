import {
  findMissingTranslationKeys,
  sanitizeBidiText,
  validateProposalTemplate,
} from "../missingKeyDetector";

describe("i18n missing keys and proposal templates", () => {
  it("detects missing translation keys against base locale", () => {
    const missing = findMissingTranslationKeys(
      { submit: "Submit", cancel: "Cancel" },
      { submit: "Enviar", cancel: "" },
    );
    expect(missing).toEqual(["cancel"]);
  });

  it("rejects malformed templates and bidi spoofing characters", () => {
    expect(() =>
      validateProposalTemplate({
        id: "t1",
        version: "1.0.0",
        owner: "team",
        reviewStatus: "approved",
        locales: {
          en: { title: "Safe \u202Espoof", body: "Body" },
        },
      }),
    ).toThrow(/bidi/i);

    expect(sanitizeBidiText("DAO\u202EName")).toBe("DAOName");
  });
});
