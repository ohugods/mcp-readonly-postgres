import { describe, expect, it } from "vitest";
import { maskRow, maskValue } from "../src/mask.js";

describe("maskValue", () => {
  it("masks emails but keeps the shape", () => {
    expect(maskValue("maria.silva@example.com.br", "email")).toBe("m******@e******.com.br");
  });
  it("keeps only the last 4 digits of phones", () => {
    expect(maskValue("+55 (27) 99876-5432", "phone")).toBe("***5432");
  });
  it("masks each part of a name", () => {
    expect(maskValue("Ana Souza", "name")).toBe("A** S****");
  });
  it("redacts", () => {
    expect(maskValue("anything", "redact")).toBe("[redacted]");
  });
  it("passes nulls through", () => {
    expect(maskValue(null, "email")).toBeNull();
  });
});

describe("maskRow", () => {
  it("masks only configured columns", () => {
    expect(maskRow({ id: 1, email: "a@b.co" }, { email: "email" })).toEqual({ id: 1, email: "*@*.co" });
  });
});
