---
layout: homepage
nav: home
body_class: academic-home
show_clustrmaps: true
---

<div class="academic-intro" id="about">
<div class="academic-bio" markdown="1">

# {{ site.title }}

Hi! &#128075; I am Yihang Du (杜艺航). I am a first-year PhD student at The Chinese University of Hong Kong, Shenzhen (<span class="affiliation-highlight">CUHK-Shenzhen</span>), where I am advised by [Prof. Benyou Wang](https://scholar.google.com/citations?hl=en&user=Jk4vJU8AAAAJ&view_op=list_works) at [FreedomAI Lab](https://freedomintelligence.github.io/). I am also affiliated with the [Shenzhen Loop Area Institute (SLAI)](https://www.slai.edu.cn/en/home?is_preload=1).

I am currently working on **multimodal understanding and generation**.

<span class="collaboration-callout">I am actively seeking internship and research collaboration opportunities in Multimodal AI. Please feel free to reach out if you are interested in collaborating.</span>

<div class="academic-contact">
  <span>Email: {{ site.email }}</span>
  <nav aria-label="Personal links">
    <a href="{{ site.google_scholar }}"><svg class="nav-icon" width="15" height="15" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 3 1 9l11 6 9-4.91V17h2V9L12 3Zm0 13.72L5 12.9V17c0 2.21 3.13 4 7 4s7-1.79 7-4v-4.1l-7 3.82Z"/></svg>Google Scholar</a>
    <span aria-hidden="true">/</span>
    <a href="{{ site.github_link }}"><svg class="nav-icon" width="15" height="15" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 .5C5.65.5.5 5.65.5 12c0 5.08 3.29 9.39 7.86 10.91.58.11.79-.25.79-.56 0-.28-.01-1.02-.02-2-3.2.7-3.88-1.54-3.88-1.54-.52-1.33-1.28-1.69-1.28-1.69-1.05-.72.08-.7.08-.7 1.16.08 1.77 1.19 1.77 1.19 1.03 1.76 2.7 1.25 3.36.96.1-.75.4-1.25.73-1.54-2.55-.29-5.24-1.28-5.24-5.69 0-1.26.45-2.29 1.19-3.09-.12-.29-.52-1.46.11-3.05 0 0 .97-.31 3.17 1.18a11.04 11.04 0 0 1 5.77 0c2.2-1.49 3.17-1.18 3.17-1.18.63 1.59.23 2.76.11 3.05.74.8 1.19 1.83 1.19 3.09 0 4.42-2.69 5.39-5.25 5.68.41.36.78 1.06.78 2.14 0 1.54-.01 2.79-.01 3.17 0 .31.21.67.8.56A11.51 11.51 0 0 0 23.5 12C23.5 5.65 18.35.5 12 .5Z"/></svg>GitHub</a>
    <span aria-hidden="true">/</span>
    <a href="{{ '/blog/' | relative_url }}"><svg class="nav-icon" width="15" height="15" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M4 4.5A2.5 2.5 0 0 1 6.5 2H20v18.5a1.5 1.5 0 0 1-1.5 1.5H6.5A2.5 2.5 0 0 1 4 19.5v-15Zm2.5-.5a.5.5 0 0 0-.5.5v13.26c.16-.03.33-.05.5-.05H18V4H6.5Zm0 15.7a.8.8 0 0 0 0 1.6H18v-1.6H6.5ZM8.5 7.5h7v1.5h-7V7.5Zm0 3.5h7v1.5h-7V11Zm0 3.5h4.5V16H8.5v-1.5Z"/></svg>Blog</a>
    <span aria-hidden="true">/</span>
    <a href="{{ '/assets/img/WeChatQR.jpg' | relative_url }}" data-dialog-open="wechat-qr"><svg class="nav-icon" width="15" height="15" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M9.5 4C5.36 4 2 6.84 2 10.35c0 2 1.09 3.79 2.79 4.96l-.7 2.13 2.48-1.24c.9.26 1.89.4 2.93.4.34 0 .67-.02 1-.06-.21-.59-.33-1.22-.33-1.88 0-3.25 3.06-5.88 6.83-5.88.24 0 .48.01.71.03C16.95 6.02 13.56 4 9.5 4ZM7 9.1a1 1 0 1 1 0-2 1 1 0 0 1 0 2Zm5 0a1 1 0 1 1 0-2 1 1 0 0 1 0 2Zm4.83.88c-3.13 0-5.67 2.16-5.67 4.82s2.54 4.82 5.67 4.82c.68 0 1.33-.1 1.94-.29l1.86.93-.52-1.59c1.29-.89 2.12-2.29 2.12-3.87 0-2.66-2.54-4.82-5.4-4.82Zm-1.95 3.87a.85.85 0 1 1 0-1.7.85.85 0 0 1 0 1.7Zm3.85 0a.85.85 0 1 1 0-1.7.85.85 0 0 1 0 1.7Z"/></svg>WeChat</a>
  </nav>
</div>

</div>
<div class="academic-portrait">
  <img src="{{ site.avatar | relative_url }}" alt="{{ site.title }}" width="240" height="240">
</div>
</div>

{% if site.posts.size > 0 %}
<section class="home-blog-section" id="blog">
  <div class="home-section-header">
    <h2>Blog</h2>
    <a class="home-section-more" href="{{ '/blog/' | relative_url }}">All posts →</a>
  </div>

  <div class="home-blog-list">
    {% for post in site.posts limit:3 %}
    {% assign post_words = post.content | strip_html | number_of_words %}
    {% assign read_minutes = post_words | plus: 219 | divided_by: 220 %}
    {% if read_minutes < 1 %}{% assign read_minutes = 1 %}{% endif %}
    <a class="home-post{% unless post.cover %} no-cover{% endunless %}" href="{{ post.url | relative_url }}">
      {% if post.cover %}
      <img class="home-post-cover" src="{{ post.cover | relative_url }}" alt="{{ post.cover_alt | default: post.title | escape }}" loading="lazy" decoding="async">
      {% endif %}
      <div class="home-post-body">
        <span class="home-post-date"><time datetime="{{ post.date | date_to_xmlschema }}">{{ post.date | date: "%B %-d, %Y" }}</time> · {{ read_minutes }} min read</span>
        <h3>{{ post.title }}</h3>
        {% if post.subtitle or post.description %}
        <p>{{ post.subtitle | default: post.description }}</p>
        {% endif %}
        <span class="home-post-more">Read the post →</span>
      </div>
    </a>
    {% endfor %}
  </div>
</section>
{% endif %}

{% include publications.md %}

## Experience

<div class="timeline-list">
  <div class="timeline-item">
    <div>
      <strong>Shenzhen Loop Area Institute</strong>
      <div>Research Intern</div>
    </div>
    <div class="timeline-meta">
      <span>2026.06–2026.08</span>
    </div>
  </div>

  <div class="timeline-item">
    <div>
      <strong>CUHK-Shenzhen</strong>
      <div>Research Assistant at <a href="https://freedomintelligence.github.io/">FreedomAI Lab</a></div>
      <div class="timeline-note">Supervisor: <a href="https://wabyking.github.io/old.html">Prof. Benyou Wang</a> and <a href="https://scholar.google.com/citations?user=-zzJSRQAAAAJ&hl=en">Dr. Yan Hu</a></div>
    </div>
    <div class="timeline-meta">
      <span>2025.08–2026.04</span>
    </div>
  </div>

  <div class="timeline-item">
    <div>
      <strong>Emory University</strong>
      <div>Research Assistant</div>
      <div class="timeline-note">Supervisor: <a href="https://med.emory.edu/directory/profile/?u=XSUN28">Prof. Xiaobo Sun</a></div>
    </div>
    <div class="timeline-meta">
      <span>2025.02–2025.08</span>
    </div>
  </div>
</div>

## Misc

<!-- {% include friends.html %} -->

I am a big fan of Podcasts and I enjoy playing table tennis. I am trying to learn tennis.  
I love photography and capture my travels with a SONY A7M4.

<figure class="home-photo">
  <img src="{{ "/assets/img/tokyo-1.jpg" | relative_url }}" alt="At Tower Records in Shibuya, Tokyo">
  <figcaption>At Tower Records | Shibuya, Tokyo 2025.</figcaption>
</figure>

---
