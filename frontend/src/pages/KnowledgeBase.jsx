import { useState } from "react";
import { aiService } from "../services/aiService.js";

function KnowledgeBase() {
  const articles = [
    { id: 1, title: "Report a maintenance issue", category: "Maintenance", icon: "🔧", description: "Give the campus team enough information to find and repair the issue.", tips: ["Include the building and room number.", "Describe what is broken and when it started.", "Attach a clear photo when useful."] },
    { id: 2, title: "Troubleshoot campus Wi-Fi", category: "Internet", icon: "📶", description: "Try basic network checks before reporting a campus connectivity problem.", tips: ["Confirm Wi-Fi is enabled on your device.", "Reconnect to the official campus network.", "Include your building and approximate time in your report."] },
    { id: 3, title: "Keep shared spaces clean", category: "Cleanliness", icon: "🧹", description: "Report cleanliness issues with a precise location so facilities staff can respond.", tips: ["Choose the correct building or common area.", "Describe the type of cleanup needed.", "Use High priority only for urgent health concerns."] },
    { id: 4, title: "Report a power issue", category: "Electricity", icon: "⚡", description: "Electrical faults can be hazardous. Keep a safe distance and report them promptly.", tips: ["Do not touch exposed wiring.", "State whether power is out for one room or a wider area.", "Mention visible sparks, smoke, or burning smells as urgent."] },
    { id: 5, title: "CampusFix complaint tips", category: "CampusFix", icon: "📋", description: "A clear complaint helps the right campus team understand and resolve the issue.", tips: ["Use a short, specific title.", "Select the closest matching category.", "Track progress from your dashboard."] },
    { id: 6, title: "Report a hostel facility issue", category: "Hostel", icon: "🏠", description: "Get quick help for hostel room, furniture, water, or common-area issues.", tips: ["Mention your hostel block, floor, and room number.", "Include whether the issue affects your room or the whole floor.", "Report water or lock issues promptly for faster resolution."] },
  ];
  const [search, setSearch] = useState("");
  const [selectedCategory, setSelectedCategory] = useState("All");
  const [question, setQuestion] = useState('');
  const [answer, setAnswer] = useState(null);
  const [answerError, setAnswerError] = useState('');
  const [answerLoading, setAnswerLoading] = useState(false);
  const askQuestion = async (event) => {
    event.preventDefault(); setAnswerError(''); setAnswer(null); setAnswerLoading(true);
    try { setAnswer(await aiService.answerKnowledge({ question })); }
    catch (error) { setAnswerError(error.message || 'The help assistant is unavailable. Use article search instead.'); }
    finally { setAnswerLoading(false); }
  };
  // ==========================================
  // FILTER ARTICLES
  // ==========================================

  const normalizeText = (value) =>
    String(value || "")
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, " ")
      .replace(/\s+/g, " ")
      .trim();

  const compactText = (value) =>
    String(value || "")
      .toLowerCase()
      .replace(/[^a-z0-9]/g, "");

  const filteredArticles = articles.filter((article) => {
    const query = search.trim();
    const searchable = [
      article.title,
      article.category,
      article.description,
      ...(article.tips || []),
    ].join(" ");

    const normalizedQuery = normalizeText(query);
    const normalizedSearchable = normalizeText(searchable);
    const compactQuery = compactText(query);
    const compactSearchable = compactText(searchable);

    const matchesSearch =
      !query ||
      (compactQuery.length > 0 && compactSearchable.includes(compactQuery)) ||
      (normalizedQuery.length > 0 &&
        normalizedQuery
          .split(" ")
          .every((term) => normalizedSearchable.includes(term))) ||
      (normalizedQuery.length === 0 &&
        compactQuery.length === 0 &&
        searchable.toLowerCase().includes(query.toLowerCase()));

    const matchesCategory =
      selectedCategory === "All" ||
      article.category === selectedCategory;

    return matchesSearch && matchesCategory;
  });


  // ==========================================
  // MAIN UI
  // ==========================================

  return (
    <div className="knowledge-page">

      {/* Header */}

      <div className="page-header">

        <div>

          <h1>
            Knowledge Base 📚
          </h1>

          <p>
            Find quick solutions to common campus problems.
          </p>

        </div>

      </div>


      {/* API Status */}

      <div className="api-status">

        CampusFix help articles

      </div>

      <section className="knowledge-ai-panel" aria-labelledby="knowledge-ai-heading">
        <h2 id="knowledge-ai-heading">Ask the Knowledge Base</h2>
        <p>Answers are limited to available CampusFix help articles and include their sources.</p>
        <form onSubmit={askQuestion}>
          <label htmlFor="knowledge-question">Your question</label>
          <textarea id="knowledge-question" required minLength={5} maxLength={1000} value={question} onChange={(event) => setQuestion(event.target.value)} placeholder="Ask about reporting a campus issue…" />
          <button className="submit-btn" type="submit" disabled={answerLoading || question.trim().length < 5}>{answerLoading ? 'Searching and answering…' : 'Ask question'}</button>
        </form>
        {answerError && <p className="login-error" role="alert">{answerError}</p>}
        {answer && <div className="knowledge-answer" role="status"><h3>Answer</h3><p>{answer.answer}</p>{answer.sources.length > 0 && <div><strong>Sources</strong><ul>{answer.sources.map((source) => <li key={source.id}><a href={source.url}>{source.title}</a></li>)}</ul></div>}</div>}
      </section>


      {/* Search */}

      <div className="knowledge-search">

        <input
          aria-label="Search help articles"
          type="text"
          placeholder="Search for a problem..."
          value={search}
          onChange={(e) =>
            setSearch(e.target.value)
          }
        />

      </div>


      {/* Categories */}

      <div className="knowledge-categories">

        <button
          className={
            selectedCategory === "All"
              ? "active-category"
              : ""
          }
          onClick={() =>
            setSelectedCategory("All")
          }
        >
          All
        </button>


        <button
          className={
            selectedCategory === "Hostel"
              ? "active-category"
              : ""
          }
          onClick={() =>
            setSelectedCategory("Hostel")
          }
        >
          🏠 Hostel
        </button>


        <button
          className={
            selectedCategory === "Internet"
              ? "active-category"
              : ""
          }
          onClick={() =>
            setSelectedCategory("Internet")
          }
        >
          📶 Internet
        </button>


        <button
          className={
            selectedCategory === "Cleanliness"
              ? "active-category"
              : ""
          }
          onClick={() =>
            setSelectedCategory("Cleanliness")
          }
        >
          🧹 Cleanliness
        </button>


        <button
          className={
            selectedCategory === "Maintenance"
              ? "active-category"
              : ""
          }
          onClick={() =>
            setSelectedCategory("Maintenance")
          }
        >
          🔧 Maintenance
        </button>


        <button
          className={
            selectedCategory === "Electricity"
              ? "active-category"
              : ""
          }
          onClick={() =>
            setSelectedCategory("Electricity")
          }
        >
          ⚡ Electricity
        </button>


        <button
          className={
            selectedCategory === "CampusFix"
              ? "active-category"
              : ""
          }
          onClick={() =>
            setSelectedCategory("CampusFix")
          }
        >
          📋 CampusFix
        </button>

      </div>


      {/* Articles */}

      <div className="knowledge-grid">

        {filteredArticles.length === 0 ? (

          <div className="knowledge-empty">

            <h2>
              No articles found 🔍
            </h2>

            <p>
              Try searching for another problem.
            </p>

          </div>

        ) : (

          filteredArticles.map((article) => (

            <div
              className="knowledge-card"
              key={article.id}
              id={['maintenance-report', 'campus-wifi', 'shared-spaces', 'power-issue', 'campusfix-tips'][article.id - 1]}
            >

              {/* Icon */}

              <div className="knowledge-icon">

                {article.icon}

              </div>


              {/* Content */}

              <div className="knowledge-content">

                <span className="article-category">

                  {article.category}

                </span>


                <h2>

                  {article.title}

                </h2>


                <p>

                  {article.description}

                </p>


                {/* Tips */}

                <div className="article-tips">

                  <h3>
                    Quick Tips
                  </h3>

                  <ul>

                    {article.tips.map(
                      (tip, index) => (

                        <li key={index}>
                          {tip}
                        </li>

                      )
                    )}

                  </ul>

                </div>

              </div>

            </div>

          ))

        )}

      </div>

    </div>
  );
}

export default KnowledgeBase;
