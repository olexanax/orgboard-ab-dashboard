const CV_URL = 'https://drive.google.com/file/d/1lk6r4HzwmxASrRzsbobk74RUr8_Ibim-/view'
const SITE_URL = 'https://oleksandr-sylko.vercel.app/'

export function AboutPage() {
  return (
    <section className="about" aria-label="About the author">
      <a className="about__back" href="#/" aria-label="Back to dashboard">
        <span aria-hidden="true">←</span> Back
      </a>
      <p className="about__greeting">Dear OrgBoard team,</p>
      <p>
        Thank you for the opportunity to work on this assessment. I genuinely enjoyed building this
        dashboard, and I hope you enjoy using it as much as I enjoyed making it.{' '}
        <span role="img" aria-label="smiling face">
          🙂
        </span>
      </p>
      <p className="about__closing">
        Best regards,
        <br />
        Oleksandr Sylko
      </p>
      <p className="about__links">
        <a className="about__button" href={CV_URL} target="_blank" rel="noopener noreferrer">
          Open my CV
        </a>
        <a className="about__button" href={SITE_URL} target="_blank" rel="noopener noreferrer">
          Visit my website
        </a>
      </p>
    </section>
  )
}
