// SSR contract for interactive forms: JS-handled forms must emit method="post"
// with disabled submit buttons until hydration so clicks or Enter cannot fire
// a native POST or leak fields into a GET URL, while plain HTML sign-in forms
// stay enabled so sign-in works without JavaScript.

import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { useActionForm } from "./use-action-form";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
  usePathname: () => "/explore",
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock("@/actions/project", () => ({
  publishProject: vi.fn(),
  updateProject: vi.fn(),
  uploadDocumentImage: vi.fn(),
}));

vi.mock("@/actions/comment", () => ({
  postComment: vi.fn(),
}));

vi.mock("@/components/leaflet/leaflet-editor-dynamic", () => ({
  default: () => null,
}));

vi.mock("@/components/maps/location-picker", () => ({
  LocationField: () => null,
}));

const { ProjectForm } = await import("@/components/records/project-form");
const { default: CommentComposer } = await import("@/components/social/comment-composer");
const { SignInButton } = await import("@/components/accounts/sign-in-button");
const { default: HeroCta } = await import("@/components/landing/hero-cta");

function extractTag(html: string, pattern: RegExp): string {
  const match = html.match(pattern);
  expect(match, `expected ${pattern} in SSR HTML`).not.toBeNull();
  return match?.[0] ?? "";
}

const hasDisabledAttr = (tag: string) => /\sdisabled(?:="")?(?=[\s>])/.test(tag);

function SampleSettingsForm() {
  const form = useActionForm({
    defaultValues: { name: "" },
    action: async () => ({ ok: true as const }),
    onDone: () => {},
    lost: "No answer.",
  });
  return (
    <form.AppForm>
      <form.Form>
        <form.AppField name="name">{(field) => <field.TextField label="Name" />}</form.AppField>
        <form.SaveActions onCancel={() => {}} />
      </form.Form>
    </form.AppForm>
  );
}

describe("SSR form contract", () => {
  it("renders method=post and disables submit before hydration in useActionForm + SaveActions", () => {
    const html = renderToStaticMarkup(<SampleSettingsForm />);
    const formTag = extractTag(html, /<form\b[^>]*>/);
    const submitTag = extractTag(html, /<button\b[^>]*type="submit"[^>]*>/);

    expect(formTag).toContain('method="post"');
    expect(hasDisabledAttr(submitTag)).toBe(true);
  });

  it("renders method=post and disables Publish before hydration on ProjectForm", () => {
    const html = renderToStaticMarkup(
      <ProjectForm repo="did:plc:projectowner111111111111" places={[]} cancelHref="/work" />,
    );
    const formTag = extractTag(html, /<form\b[^>]*>/);
    const submitTag = extractTag(html, /<button\b[^>]*type="submit"[^>]*>/);

    expect(formTag).toContain('method="post"');
    expect(hasDisabledAttr(submitTag)).toBe(true);
  });

  it("renders method=post and disables Comment before hydration on CommentComposer", () => {
    const html = renderToStaticMarkup(
      <CommentComposer
        repo="did:plc:viewer11111111111111111"
        subject="at://did:plc:owner111111111111111111/org.hypercerts.collection/one"
        onPosted={() => {}}
      />,
    );
    const formTag = extractTag(html, /<form\b[^>]*>/);
    const submitTag = extractTag(html, /<button\b[^>]*type="submit"[^>]*>/);

    expect(formTag).toContain('method="post"');
    expect(hasDisabledAttr(submitTag)).toBe(true);
  });

  it("keeps plain HTML sign-in forms enabled in SSR so sign-in works without JavaScript", () => {
    for (const element of [<SignInButton key="btn" />, <HeroCta key="hero" />]) {
      const html = renderToStaticMarkup(element);
      const formTag = extractTag(html, /<form\b[^>]*>/);
      const submitTag = extractTag(html, /<button\b[^>]*type="submit"[^>]*>/);

      expect(formTag).toContain('method="post"');
      expect(formTag).toContain('action="/oauth/sign-in"');
      expect(hasDisabledAttr(submitTag)).toBe(false);
    }
  });
});
