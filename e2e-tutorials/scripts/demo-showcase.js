import Post from "../../src/models/post.model.js";
import Expert from "../../src/models/expert.model.js";
import BusinessPartner from "../../src/models/business-partner.model.js";
import User from "../../src/models/user.model.js";

const image = (key, alt) => ({ img: `/images/demo/${key}-medium.webp`, imgDesc: alt });

/**
 * One blog post, one team member and one business partner, so that /blog, /nas-tim and
 * /saradnici are not empty pages in a tour of the site. Safe to call more than once.
 * Needs an existing user (the post's author) - call it after seedEmployee().
 */
export async function seedDemoShowcase() {
  const author = await User.findOne();
  if (author && !(await Post.exists({ slug: "demo-nega-koze" }))) {
    await Post.create({
      title: "Nega kože u pet koraka",
      slug: "demo-nega-koze",
      excerpt: "Jednostavni svakodnevni koraci koji stvarno prave razliku.",
      coverImage: image("blog-nega-koze", "Nega kože"),
      author: author._id,
      status: "published",
      publishedAt: new Date(),
    });
  }
  if (!(await Expert.exists({ slug: "demo-jelena-petrovic" }))) {
    await Expert.create({
      firstName: "Jelena",
      lastName: "Petrović",
      slug: "demo-jelena-petrovic",
      title: "Kozmetički tehničar",
      shortBio: "Nega lica i tretmani za zdrav ten.",
      image: image("ekspert", "Jelena Petrović"),
    });
  }
  if (!(await BusinessPartner.exists({ slug: "demo-kozmeticka-laboratorija" }))) {
    await BusinessPartner.create({
      name: "Demo kozmetička laboratorija",
      slug: "demo-kozmeticka-laboratorija",
      shortDescription: "Dobavljač profesionalne kozmetike.",
      coverImage: image("saradnik", "Kozmetička laboratorija"),
      outboundUrl: "https://partner.example/",
    });
  }
}
